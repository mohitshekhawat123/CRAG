import React from 'react'
import { HeroSection } from "../../components/Home/HeroSection"
import { Categories } from "../../components/Home/Categories"
import { ProductGrid } from "../../components/Home/ProductGrid"
import { SaleBanner } from "../../components/Home/SaleBanner"
import { BrandStory } from "../../components/Home/BrandStory"
import { Testimonials } from "../../components/Home/Testimonials"
import { Newsletter } from "../../components/Home/Newsletter"
import { FadeUpSection } from "../../components/Animations"



const Home = () => {
  return (
    <div className="w-full flex flex-col min-h-screen">
      {/* 1. Hero Banner */}
      <HeroSection />

      {/* 2. Categories Grid */}
      <FadeUpSection delay={0.1}>
        <Categories />
      </FadeUpSection>

      {/* 3. Featured / Trending Products (Has internal stagger) */}
      <ProductGrid
        title="Trending Now"
        subtitle="Our most loved pieces this week."
        sort="rating"
      />

      {/* 4. Sale Banner (Drives Conversions) */}
      <FadeUpSection delay={0.1}>
        <SaleBanner />
      </FadeUpSection>

      {/* 5. New Arrivals (Has internal stagger) */}
      <ProductGrid
        title="New Arrivals"
        subtitle="Explore the latest drops in our collection."
        viewAllLink="/new-arrivals"
        sort="newest"
      />

      {/* 6. Brand Story */}
      <FadeUpSection delay={0.1}>
        <BrandStory />
      </FadeUpSection>

      {/* 7. Customer Reviews / Social Proof */}
      <FadeUpSection delay={0.1}>
        <Testimonials />
      </FadeUpSection>

      {/* 8. Newsletter Signup */}
      <FadeUpSection delay={0.1}>
        <Newsletter />
      </FadeUpSection>
    </div>
  )
}

export default Home
