require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const multer = require("multer");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path"); // ✅ ADDED

const cloudinary = require("cloudinary").v2;
const { CloudinaryStorage } = require("multer-storage-cloudinary");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: "*" }
});

app.use(cors());
app.use(express.json());

// ✅ SERVE FRONTEND (ADDED)
app.use(express.static(path.join(__dirname, "public")));


// ================== MONGODB ==================

mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB Connected"))
  .catch(err => console.log("MongoDB Error:", err));


// ================== MODELS ==================

const Book = mongoose.model("Book", {
  title: String,
  room: String,
  file: String,
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// 🔥 UPDATED MODEL (USERNAME ADDED)
const Message = mongoose.model("Message", {
  sender: String,
  username: String,
  text: String,
  room: String,
  time: {
    type: Date,
    default: Date.now
  }
});


// ================== CLOUDINARY ==================

cloudinary.config({
  cloud_name: process.env.CLOUD_NAME,
  api_key: process.env.API_KEY,
  api_secret: process.env.API_SECRET
});

const storage = new CloudinaryStorage({
  cloudinary,
  params: {
    folder: "pdf-library",
    resource_type: "raw",
    content_disposition: "inline"
  }
});

const upload = multer({ storage });


// ================== HELPERS ==================

function formatBook(book) {
  return {
    id: book._id.toString(),
    title: book.title,
    room: book.room,
    file: book.file,
    createdAt: book.createdAt
  };
}


// ================== ROUTES ==================

// ❌ REMOVED THIS BLOCK AS YOU SAID
// app.get("/", (req, res) => {
//   res.send("Backend is running 🚀");
// });


// 📤 Upload PDF
app.post("/upload", upload.single("pdf"), async (req, res) => {
  try {
    const { title, room } = req.body;

    if (!room) return res.status(400).json({ error: "Room is required" });
    if (!req.file) return res.status(400).json({ error: "PDF not uploaded" });

    const book = await Book.create({
      title,
      room,
      file: req.file.path
    });

    const formatted = formatBook(book);

    io.to(room).emit("new-book", formatted);

    res.json(formatted);

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});


// 📥 Get PDFs
app.get("/books/:room", async (req, res) => {
  try {
    const books = await Book.find({ room: req.params.room })
      .sort({ createdAt: -1 });

    res.json(books.map(formatBook));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// 📥 Messages
app.get("/messages/:room", async (req, res) => {
  try {
    const messages = await Message.find({ room: req.params.room })
      .sort({ time: 1 })
      .limit(200);

    res.json(messages);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// ================== DELETE BOOK ==================

app.delete("/book/:id", async (req, res) => {
  try {
    const deleted = await Book.findByIdAndDelete(req.params.id);

    if (!deleted) {
      return res.status(404).json({ error: "Book not found" });
    }

    io.emit("book-deleted", req.params.id);

    res.json({ success: true });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// ================== MOVE BOOK ==================

app.patch("/book/move/:id", async (req, res) => {
  try {
    const { room } = req.body;

    if (!room) {
      return res.status(400).json({ error: "Room required" });
    }

    const oldBook = await Book.findById(req.params.id);

    const book = await Book.findByIdAndUpdate(
      req.params.id,
      { room },
      { new: true }
    );

    if (!book) return res.status(404).json({ error: "Not found" });

    const formatted = formatBook(book);

    if (oldBook) {
      io.to(oldBook.room).emit("book-moved", formatted);
    }

    io.to(room).emit("book-moved", formatted);

    res.json(formatted);

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// ================== MESSAGE DELETE ==================

app.delete("/message/:id", async (req, res) => {
  try {
    const deleted = await Message.findByIdAndDelete(req.params.id);

    if (!deleted) {
      return res.status(404).json({ error: "Message not found" });
    }

    io.to(deleted.room).emit("message-deleted", {
      id: req.params.id,
      room: deleted.room
    });

    res.json({ success: true });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// ================== SOCKET ==================

io.on("connection", (socket) => {
  console.log("User connected");

  socket.on("joinRoom", (room) => {
    socket.join(room);
  });

  socket.on("sendMessage", async (data) => {
    try {
      const msg = await Message.create({
        sender: data.sender,
        username: data.username,
        text: data.text,
        room: data.room
      });

      const formattedMsg = {
        _id: msg._id,
        sender: msg.sender,
        username: msg.username,
        text: msg.text,
        room: msg.room,
        time: msg.time
      };

      io.to(data.room).emit("receiveMessage", formattedMsg);

    } catch (err) {
      console.error(err);
    }
  });

  socket.on("disconnect", () => {
    console.log("User disconnected");
  });
});


// ================== SERVER ==================

const PORT = process.env.PORT || 5000;

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});


// ================== SOCKET SAFETY FIX ==================

io.engine.on("connection_error", (err) => {
  console.log("Socket error:", err);
});