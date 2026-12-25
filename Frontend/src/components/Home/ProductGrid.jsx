import React, { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { fetchProducts } from "../../utils/productsApi"

import { Button } from "@/components/ui/button"
import { StaggerContainer, StaggerItem } from "../../components/Animations"
import { ProductCard } from "../ProductCard"

// Generic Product Grid component that can be used for "Trending" or "New Arrivals"
export function ProductGrid({ title, subtitle, products: passedProducts, sort = "rating", viewAllLink = "/products" }) {
  const [fetched, setFetched] = useState([])
  const [loading, setLoading] = useState(!passedProducts)

  useEffect(() => {
    if (passedProducts) return
    fetchProducts({ sort, limit: 4, page: 1 })
      .then(setFetched)
      .catch(() => setFetched([]))
      .finally(() => setLoading(false))
  }, [passedProducts, sort])

  const products = passedProducts || fetched
  if (!loading && products.length === 0) return null

  return (
    <section className="py-16 md:py-24 bg-white">
      <div className="container mx-auto px-4 md:px-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-10 gap-4">
          <div>
            <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-2 text-[#111111]">{title}</h2>
            {subtitle && <p className="text-[#6b7280] text-lg">{subtitle}</p>}
          </div>
          <Button variant="outline" asChild className="shrink-0 w-full md:w-fit text-[#111111] border-[#111111] hover:bg-[#111111] hover:text-white transition-colors">
            <Link to={viewAllLink}>View All</Link>
          </Button>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 md:gap-8">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-96 animate-pulse rounded-2xl bg-gray-100" />
            ))}
          </div>
        ) : (
        <StaggerContainer className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 md:gap-8">
          {products.map((product) => (
            <StaggerItem key={product.id}>
              <ProductCard product={product} />
            </StaggerItem>
          ))}
        </StaggerContainer>
        )}
      </div>
    </section>
  )
}
