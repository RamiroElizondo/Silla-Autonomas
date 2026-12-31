import type { MetadataRoute } from "next";

/**
 * Manifest para "Agregar a inicio". En iPhone es obligatorio para recibir
 * notificaciones push: Safari solo las permite a una página agregada a la
 * pantalla de inicio que se abre como app (display: standalone).
 *
 * Sin `start_url` a propósito: el estándar toma la página desde la que se
 * agregó, así el ícono abre el sillón cuyo QR escaneó el cliente (la home
 * solo dice "escaneá el QR"). `scope: "/"` mantiene dentro de la app las
 * páginas de la sesión y de la cola.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Relajá · Sillones de masaje",
    short_name: "Relajá",
    description: "Pagá desde tu celular y disfrutá tu masaje",
    scope: "/",
    display: "standalone",
    background_color: "#f7f2e9",
    theme_color: "#f7f2e9",
    lang: "es",
    icons: [
      { src: "/iconos/icono-192.png", sizes: "192x192", type: "image/png" },
      { src: "/iconos/icono-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/iconos/icono-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
