import fs from "fs";
import path from "path";

const distTemplates = "dist/templates";
const srcTemplates = "src/templates";
const distUploads = "dist/uploads";

fs.mkdirSync(distTemplates, { recursive: true });
fs.mkdirSync(distUploads, { recursive: true });

// Copy templates
if (fs.existsSync(srcTemplates)) {
    fs.cpSync(srcTemplates, distTemplates, { recursive: true });
    console.log("✅ Copied templates successfully");
} else {
    console.log("⚠️ No templates folder found in src/");
}
