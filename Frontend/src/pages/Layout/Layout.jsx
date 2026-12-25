import React, { useCallback } from 'react'
import Header from '../../components/Header/Header'
import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import Footer from '../../components/Footer/Footer'
import useIdleTimeout from '../../hooks/useIdleTimeout'
import { useAuth } from '../../context/AuthContext'

const Layout = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();

  const handleLogout = useCallback(async () => {
    // Only attempt logout if we are not already on the login or register page
    if (user && location.pathname !== '/login' && location.pathname !== '/register') {
      try {
        await logout();
        alert('You have been automatically logged out due to inactivity.');
        navigate('/login');
      } catch (err) {
        console.error('Logout error:', err);
      }
    }
  }, [user, logout, location.pathname, navigate]);

  useIdleTimeout(handleLogout, 15 * 60 * 1000); // 15 minutes

  return (
    <div className="flex flex-col min-h-screen pb-16 lg:pb-0">
      <Header />
      <main className="flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  )
}

export default Layout
