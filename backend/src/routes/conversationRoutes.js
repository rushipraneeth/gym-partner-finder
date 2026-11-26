import express from "express";
import protect from "../middleware/authMiddleware.js";
import {
  createOrGetConversation,
  getUserConversations,
  getConversationById,
} from "../controllers/conversationController.js";

const router = express.Router();

router.post("/", protect, createOrGetConversation);
router.get("/user/all", protect, getUserConversations);
router.get("/:id", protect, getConversationById);

export default router;