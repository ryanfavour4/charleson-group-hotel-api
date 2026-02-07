// import fs from "fs";
// import fetch from "node-fetch"; // Node 18+ has fetch built in
// import FormData from "form-data";
// import { getEnv } from "#src/utils/env";

// // helper: send file to remove.bg
// export default async function removeBg(filePath: string): Promise<Buffer> {
//     const formData = new FormData();
//     formData.append("size", "auto");
//     formData.append("image_file", fs.createReadStream(filePath));

//     const response = await fetch("https://api.remove.bg/v1.0/removebg", {
//         method: "POST",
//         headers: { "X-Api-Key": getEnv("REMOVE_BG_API_KEY") },
//         body: formData,
//     });

//     if (!response.ok) {
//         throw new Error(
//             `remove.bg failed: ${response.status} ${response.statusText}`
//         );
//     }

//     const arrayBuffer = await response.arrayBuffer();
//     return Buffer.from(arrayBuffer);
// }
