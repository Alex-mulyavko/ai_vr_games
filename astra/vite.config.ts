import ssl from "@vitejs/plugin-basic-ssl";
export default {
  plugins: process.env.HTTPS === "1" ? [ssl()] : [],
  server: { fs: { strict: true, allow: [process.cwd()] } },
};
