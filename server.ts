import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import multer from "multer";

const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
});

async function startServer() {
  const app = express();
  const PORT = process.env.PORT || 3000;

  app.use(express.json());

  // API Route: Handle file upload and return the file metadata and dataURL
  // The actual heavy lifting API analysis happens on the frontend.
  app.post("/api/upload", upload.single("file"), (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const file = req.file;
      const base64 = file.buffer.toString("base64");
      const mimeType = file.mimetype;
      
      // We send the base64 string back to the frontend
      // The frontend uses this inlineData with Gemini directly.
      res.json({ 
        success: true, 
        base64,
        mimeType,
        fileName: file.originalname,
        size: file.size
      });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "Error processing the file." });
    }
  });

  // API Route: Health
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // Production setup
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((e) => console.error("Error starting server", e));
