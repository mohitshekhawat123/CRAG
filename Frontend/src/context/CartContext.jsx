import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import customFetch from '../utils/api'
import { fetchProduct } from '../utils/productsApi'
import { useAuth } from './AuthContext'

const CartContext = createContext()
export const useCart = () => useContext(CartContext)

const GUEST_KEY = 'crag_guest_cart'
const readGuest = () => {
    try { return JSON.parse(localStorage.getItem(GUEST_KEY)) || [] } catch { return [] }
}
const writeGuest = (items) => localStorage.setItem(GUEST_KEY, JSON.stringify(items))

// Hydrate raw {productId, variantId, quantity} rows with live product data.
const hydrate = async (rows) => {
    const items = await Promise.all(rows.map(async (row) => {
        const product = await fetchProduct(row.productId).catch(() => null)
        if (!product) return null
        const variant = product.variants.find(v => v.id === row.variantId)
            || product.variants.find(v => v.isDefault) || product.variants[0]
        return {
            ...product,
            variantId: variant?.id,
            price: variant ? variant.price : product.price,
            stock: variant ? variant.stock : product.stock,
            inStock: variant ? variant.stock > 0 : product.inStock,
            qty: row.quantity,
            attributes: row.attributes || variant?.attributes || {},
        }
    }))
    return items.filter(Boolean)
}

export const CartProvider = ({ children }) => {
    const { user, loading: authLoading } = useAuth()
    const [cartItems, setCartItems] = useState([])
    const [toastState, setToastState] = useState({ visible: false, message: "" })
    const mergedForRef = useRef(null)
    const cartVersion = useRef(0)

    const showToast = (message) => {
        setToastState({ visible: true, message })
        setTimeout(() => setToastState({ visible: false, message: "" }), 3000)
    }

    const loadAccountCart = useCallback(async () => {
        const version = ++cartVersion.current
        const res = await customFetch("/api/cart")
        if (!res.ok) return
        const data = await res.json()
        const items = await hydrate(data.cart || [])
        if (version === cartVersion.current) setCartItems(items)
    }, [])

    // Guest cart lives in localStorage; on login it merges into the
    // account cart (stock caps enforced server-side, failures skipped).
    useEffect(() => {
        if (authLoading) return
        ;(async () => {
            try {
                if (!user) {
                    setCartItems(await hydrate(readGuest()))
                    return
                }
                if (mergedForRef.current !== user.id) {
                    mergedForRef.current = user.id
                    const guest = readGuest()
                    for (const item of guest) {
                        await customFetch("/api/cart/add", {
                            method: "POST",
                            body: JSON.stringify({ productId: item.productId, variantId: item.variantId, quantity: item.quantity }),
                        }).catch(() => {})
                    }
                    if (guest.length) writeGuest([])
                }
                await loadAccountCart()
            } catch (e) {
                console.error("Failed to load cart", e)
            }
        })()
    }, [user, authLoading, loadAccountCart])

    const pickVariant = (product, attributes) => {
        if (attributes?.variantId) return product.variants?.find(v => v.id === attributes.variantId)
        return product.variants?.find(v =>
            (!attributes?.size || v.attributes?.size === attributes.size) &&
            (!attributes?.color || v.attributes?.color === attributes.color)
        ) || product.variants?.find(v => v.isDefault) || product.variants?.[0]
    }

    const addToCart = async (product, quantity = 1, attributes = {}, skipSync = false) => {
        const variant = pickVariant(product, attributes)
        if (variant && variant.stock === 0) { showToast(`${product.name} is out of stock.`); return }
        const row = {
            productId: product.id, variantId: variant?.id, quantity,
            attributes: { size: attributes?.size, color: attributes?.color },
        }
        if (!user) {
            const guest = readGuest()
            const existing = guest.find(i => i.productId === row.productId && i.variantId === row.variantId)
            if (existing) existing.quantity += quantity
            else guest.push(row)
            writeGuest(guest)
            setCartItems(await hydrate(guest))
            showToast(`Added ${product.name} to cart.`)
            return
        }
        if (!skipSync) {
            const res = await customFetch("/api/cart/add", {
                method: "POST",
                body: JSON.stringify(row),
            }).catch(() => null)
            if (res && !res.ok) {
                const data = await res.json().catch(() => ({}))
                showToast(data.error || "Could not add to cart.")
                return
            }
            await loadAccountCart()
        }
        showToast(`Added ${product.name} to cart.`)
    }

    const removeFromCart = async (product, attributes = {}, skipSync = false) => {
        const variantId = product.variantId || attributes?.variantId
        if (!user) {
            const guest = readGuest().filter(i => !(i.productId === product.id && i.variantId === variantId))
            writeGuest(guest)
            setCartItems(await hydrate(guest))
            return
        }
        setCartItems(prev => prev.filter(i => !(i.id === product.id && i.variantId === variantId)))
        if (!skipSync) {
            const qs = variantId ? `?variantId=${variantId}` : ""
            await customFetch(`/api/cart/remove/${product.id}${qs}`, { method: "DELETE" }).catch(() => {})
            await loadAccountCart()
        }
    }

    const updateQuantity = async (product, attributes = {}, newQty) => {
        if (newQty < 1) return
        const variantId = product.variantId || attributes?.variantId
        if (!user) {
            const guest = readGuest().map(i =>
                i.productId === product.id && i.variantId === variantId ? { ...i, quantity: newQty } : i)
            writeGuest(guest)
            setCartItems(await hydrate(guest))
            return
        }
        const res = await customFetch("/api/cart/update", {
            method: "PUT",
            body: JSON.stringify({ productId: product.id, variantId, quantity: newQty }),
        }).catch(() => null)
        if (res && !res.ok) {
            const data = await res.json().catch(() => ({}))
            showToast(data.error || "Could not update quantity.")
        }
        await loadAccountCart()
    }

    useEffect(() => {
        if (!user) return
        const sync = (event) => {
            if (event.key === 'crag_checkout') loadAccountCart().catch(console.error)
        }
        window.addEventListener('storage', sync)
        return () => window.removeEventListener('storage', sync)
    }, [user, loadAccountCart])

    const clearCart = () => {
        cartVersion.current++
        if (!user) writeGuest([])
        setCartItems([])
        if (user) {
            try { localStorage.setItem('crag_checkout', String(Date.now())) } catch { /* Storage disabled */ }
            loadAccountCart().catch(console.error)
        }
    }

    const removeUnavailableItems = () => {
        setCartItems(prev => prev.filter(item => item.inStock !== false))
        showToast("Removed unavailable items from cart.")
    }

    const cartTotalItems = cartItems.reduce((acc, item) => item.inStock === false ? acc : acc + item.qty, 0)
    const cartSubtotal = cartItems.reduce((acc, item) => item.inStock === false ? acc : acc + (item.price * item.qty), 0)

    return (
        <CartContext.Provider value={{
            cartItems, addToCart, removeFromCart, updateQuantity,
            clearCart, removeUnavailableItems, cartTotalItems, cartSubtotal,
        }}>
            {children}
            {toastState.visible && (
                <div className="fixed top-5 right-5 z-[9999] bg-[#111111] text-white px-6 py-4 rounded-xl shadow-[0_8px_30px_rgb(0,0,0,0.22)] flex items-center gap-3">
                    <div className="w-2.5 h-2.5 bg-green-400 rounded-full shrink-0 shadow-[0_0_8px_#4ade80]" />
                    <p className="font-bold tracking-wide text-sm">{toastState.message}</p>
                </div>
            )}
        </CartContext.Provider>
    )
}
