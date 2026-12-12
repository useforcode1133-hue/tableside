import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Customer from './CustomerClassic.jsx';
import Admin from './Admin.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Routes>
      <Route path="/t/:token" element={<Customer />} />
      <Route path="/admin" element={<Admin />} />
      <Route path="*" element={<div className="empty">Scan the QR code on your table to see the menu.</div>} />
    </Routes>
  </BrowserRouter>
);
