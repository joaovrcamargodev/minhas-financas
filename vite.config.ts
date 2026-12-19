import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base relativa: funciona em https://usuario.github.io/minhas-financas/ sem configurar nada.
export default defineConfig({ base: './', plugins: [react()] })
