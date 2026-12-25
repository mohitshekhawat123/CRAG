import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import customFetch from '../utils/api';
import { fetchProduct } from '../utils/productsApi';
import { useAuth } from './AuthContext';

const WishlistContext = createContext();
export const useWishlist = () => useContext(WishlistContext);

const GUEST_KEY = 'crag_guest_wishlist';
const readGuest = () => {
    try { return JSON.parse(localStorage.getItem(GUEST_KEY)) || [] } catch { return [] }
};
const writeGuest = (ids) => localStorage.setItem(GUEST_KEY, JSON.stringify(ids));

const hydrate = async (ids) => {
    const items = await Promise.all(ids.map(id => fetchProduct(id).catch(() => null)));
    return items.filter(Boolean);
};

export const WishlistProvider = ({ children }) => {
    const { user, loading: authLoading } = useAuth();
    const [wishlistItems, setWishlistItems] = useState([]);
    const [toastState, setToastState] = useState({ visible: false, message: "" });
    const mergedForRef = useRef(null);

    const showToast = (message) => {
        setToastState({ visible: true, message });
        setTimeout(() => setToastState({ visible: false, message: "" }), 3000);
    };

    const loadAccountWishlist = useCallback(async () => {
        const res = await customFetch("/api/wishlist");
        if (!res.ok) return;
        const data = await res.json();
        setWishlistItems(await hydrate((data.wishlist || []).map(i => i.productId)));
    }, []);

    // Guest wishlist in localStorage; merges into the account on login.
    useEffect(() => {
        if (authLoading) return;
        (async () => {
            try {
                if (!user) {
                    setWishlistItems(await hydrate(readGuest()));
                    return;
                }
                if (mergedForRef.current !== user.id) {
                    mergedForRef.current = user.id;
                    const guest = readGuest();
                    for (const productId of guest) {
                        await customFetch("/api/wishlist/add", {
                            method: "POST",
                            body: JSON.stringify({ productId }),
                        }).catch(() => {});
                    }
                    if (guest.length) writeGuest([]);
                }
                await loadAccountWishlist();
            } catch (e) {
                console.error("Failed to load wishlist", e);
            }
        })();
    }, [user, authLoading, loadAccountWishlist]);

    const isInWishlist = (productId) => wishlistItems.some(item => item.id === productId);

    const toggleWishlist = async (product) => {
        if (isInWishlist(product.id)) {
            await removeFromWishlist(product.id, product.name);
        } else {
            await addToWishlist(product);
        }
    };

    const addToWishlist = async (product, skipSync = false) => {
        if (isInWishlist(product.id)) {
            showToast(`${product.name} is already in your wishlist.`);
            return false;
        }
        setWishlistItems(prev => [...prev, product]);
        showToast(`Added ${product.name} to wishlist.`);
        if (!user) {
            writeGuest([...readGuest(), product.id]);
        } else if (!skipSync) {
            await customFetch("/api/wishlist/add", {
                method: "POST",
                body: JSON.stringify({ productId: product.id }),
            }).catch(() => {});
            await loadAccountWishlist();
        }
        return true;
    };

    const removeFromWishlist = async (productId, productName) => {
        setWishlistItems(prev => prev.filter(item => item.id !== productId));
        if (productName) showToast(`Removed ${productName} from wishlist.`);
        if (!user) {
            writeGuest(readGuest().filter(id => id !== productId));
        } else {
            await customFetch(`/api/wishlist/remove/${productId}`, { method: "DELETE" }).catch(() => {});
            await loadAccountWishlist();
        }
    };

    return (
        <WishlistContext.Provider value={{ wishlistItems, toggleWishlist, addToWishlist, removeFromWishlist, isInWishlist }}>
            {children}
            {toastState.visible && (
                <div className="fixed top-5 right-5 z-[9999] px-6 py-4 rounded-xl bg-white text-[#111111] font-bold text-sm shadow-[0_8px_30px_rgb(0,0,0,0.12)] border border-gray-100 flex items-center gap-3">
                    <div className="p-1.5 bg-red-50 rounded-full">
                        <svg className="w-4 h-4 text-red-500 fill-current" viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" /></svg>
                    </div>
                    {toastState.message}
                </div>
            )}
        </WishlistContext.Provider>
    );
};
