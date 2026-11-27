'use client';
import { createContext, useContext } from 'react';

// Provides the verified administrator, settings and the top-bar search text to every dashboard page.
export const AdminContext = createContext(null);
export const useAdmin = () => useContext(AdminContext);
