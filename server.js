const express = require("express");
const cors = require("cors");
const multer = require("multer");
const jwt = require("jsonwebtoken");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "opticsnap_secret_key_001";

// Photographer credentials (override via environment variables in production)
const PHOTOGRAPHER_USER = process.env.PHOTOGRAPHER_USER || "shekhar";
const PHOTOGRAPHER_PASS = process.env.PHOTOGRAPHER_PASS || "opticreach001";

const UPLOADS_DIR = path.join(__dirname, "uploads");
const DATA_DIR = path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "photos.json");

if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify([]));

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads", express.static(UPLOADS_DIR));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || ".jpg";
    cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`);
  },
});
const upload = multer({ storage });

function readDB() {
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}

function writeDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  try {
    req.user = jwt.verify(auth.slice(7), JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

function euclideanDistance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

// Photographer Login
app.post("/api/login", (req, res) => {
  const { username, password } = req.body;
  if (username === PHOTOGRAPHER_USER && password === PHOTOGRAPHER_PASS) {
    const token = jwt.sign({ username, role: "photographer" }, JWT_SECRET, { expiresIn: "12h" });
    return res.json({ token, username });
  }
  return res.status(401).json({ error: "Invalid username or password" });
});

// Upload Event Photo + Face Descriptors (Photographer only)
app.post("/api/photos", authMiddleware, upload.single("photo"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No photo uploaded" });

  let descriptors = [];
  try {
    if (req.body.descriptors) {
      descriptors = JSON.parse(req.body.descriptors);
    }
  } catch {
    descriptors = [];
  }

  const photos = readDB();
  const entry = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    filename: req.file.filename,
    url: `/uploads/${req.file.filename}`,
    originalName: req.file.originalname,
    descriptors,
    createdAt: Date.now(),
  };

  photos.unshift(entry);
  writeDB(photos);
  res.json(entry);
});

// Get all event photos (Photographer management)
app.get("/api/photos", authMiddleware, (req, res) => {
  const photos = readDB().map(({ descriptors, ...rest }) => ({
    ...rest,
    faceCount: descriptors ? descriptors.length : 0,
  }));
  res.json(photos);
});

// Delete a photo (Photographer only)
app.delete("/api/photos/:id", authMiddleware, (req, res) => {
  const photos = readDB();
  const idx = photos.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Photo not found" });

  const [removed] = photos.splice(idx, 1);
  writeDB(photos);

  const filePath = path.join(UPLOADS_DIR, removed.filename);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

  res.json({ deleted: true });
});

// Match Guest Selfie Descriptor against Event Photos
app.post("/api/match", (req, res) => {
  const { descriptor } = req.body;
  if (!Array.isArray(descriptor) || descriptor.length === 0) {
    return res.status(400).json({ error: "Valid face descriptor required" });
  }

  const photos = readDB();
  const matched = photos
    .filter((p) =>
      Array.isArray(p.descriptors) &&
      p.descriptors.some((d) => euclideanDistance(descriptor, d) < 0.55)
    )
    .map(({ id, url, originalName, createdAt }) => ({
      id,
      url,
      originalName,
      createdAt,
    }));

  res.json({ matched, totalScanned: photos.length });
});

app.listen(PORT, () => {
  console.log(`OpticSnap server running on http://localhost:${PORT}`);
});
