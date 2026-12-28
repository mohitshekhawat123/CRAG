import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { CartProvider } from './context/CartContext.jsx'
import { WishlistProvider } from './context/WishlistContext.jsx'
import { AuthProvider } from './context/AuthContext.jsx'
createRoot(document.getElementById('root')).render(
  <StrictMode>
    {import.meta.env.VITE_DEMO_MODE === 'true' && (
      <aside className="bg-amber-200 text-black text-center p-2 text-sm">
        Demo store · Sample inventory and test payments only. Use fictional details.
      </aside>
    )}
    <AuthProvider>
      <WishlistProvider>
        <CartProvider>
          <App />
        </CartProvider>
      </WishlistProvider>
    </AuthProvider>
  </StrictMode>,
)
