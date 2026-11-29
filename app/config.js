// Datos públicos del proyecto Supabase de Farmingdale (Project Settings → API).
// La "publishable key" es pública por diseño: la seguridad la dan el login y los permisos de la base.
// NUNCA poner acá la service_role / secret key.
window.FARMINGDALE_CONFIG = {
  SUPABASE_URL: "https://pfqzhdmicujfelahnust.supabase.co",
  SUPABASE_KEY: "sb_publishable_oJYkTtJ_no4dmrYx6aiqAA_voY8BTGF",
  // Servidor de compresión de PDFs (servidor-compresion/). Vacío = solo compresión sin pérdida en el navegador.
  COMPRESS_URL: "",
};
