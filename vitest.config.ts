import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Cho test hiểu đường dẫn "@/..." giống tsconfig.json.
export default defineConfig({ resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } } });
