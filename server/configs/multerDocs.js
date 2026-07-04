import multer from "multer";

// In-memory upload for course documents; the file is parsed immediately and
// only the extracted text is persisted.
const uploadDocument = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 20 * 1024 * 1024, // 20MB
  },
  fileFilter: (req, file, cb) => {
    const allowed = /\.(pdf|docx?|txt|md)$/i;
    if (allowed.test(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error("Only PDF, DOC, DOCX, TXT and MD files are allowed"), false);
    }
  },
});

export default uploadDocument;
