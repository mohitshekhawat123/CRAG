import React from 'react'
import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

// Frontend guard only — the API enforces the ADMIN role server-side too.
const AdminRoute = ({ children }) => {
  const { user, loading, isAdmin } = useAuth();

  if (loading) {
    return (
      <div className="flex-1 min-h-[70vh] flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-4 border-gray-200 border-t-[#111111] animate-spin"></div>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (!isAdmin) return <Navigate to="/" replace />;
  return children;
};

export default AdminRoute;
