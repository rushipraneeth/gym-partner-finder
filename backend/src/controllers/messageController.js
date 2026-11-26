import Message from "../models/Message.js";
import Conversation from "../models/Conversation.js";
import Connection from "../models/Connection.js";
import Block from "../models/Block.js";

export const sendMessage = async (req, res, next) => {
  try {
    const senderId = req.userId;
    const { conversationId, text } = req.body;

    if (!conversationId || !text || !text.trim()) {
      return res.status(400).json({
        success: false,
        message: "Conversation ID and message text are required.",
      });
    }

    const conversation = await Conversation.findById(conversationId);

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found.",
      });
    }

    if (
      !conversation.participants.some(
        (participant) => participant.toString() === senderId.toString()
      )
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not part of this conversation.",
      });
    }

    const otherParticipant = conversation.participants.find(
      (participant) => participant.toString() !== senderId.toString()
    );

    if (otherParticipant) {
      const [blocked, connection] = await Promise.all([
        Block.findOne({
          $or: [
            { blockerId: senderId, blockedId: otherParticipant },
            { blockerId: otherParticipant, blockedId: senderId },
          ],
        }),
        Connection.findOne({
          $or: [
            { user1: senderId, user2: otherParticipant },
            { user1: otherParticipant, user2: senderId },
          ],
        }),
      ]);

      if (blocked) {
        return res.status(403).json({
          success: false,
          message: "Blocked users cannot chat.",
        });
      }

      if (!connection) {
        return res.status(403).json({
          success: false,
          message: "You can only chat with connected partners.",
        });
      }
    }

    const message = await Message.create({
      conversationId,
      senderId,
      text: text.trim(),
    });

    const io = req.app.get("io");
    if (io) {
      io.to(conversationId.toString()).emit("receiveMessage", message);
    }

    res.status(201).json({
      success: true,
      message: "Message sent successfully.",
      data: message,
    });
  } catch (error) {
    next(error);
  }
};

export const getConversationMessages = async (req, res, next) => {
  try {
    const { conversationId } = req.params;

    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found.",
      });
    }

    if (
      !conversation.participants.some(
        (participant) => participant.toString() === req.userId.toString()
      )
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not part of this conversation.",
      });
    }

    const messages = await Message.find({ conversationId })
      .populate("senderId", "username email")
      .sort({ createdAt: 1 });

    res.status(200).json({
      success: true,
      totalMessages: messages.length,
      messages,
    });
  } catch (error) {
    next(error);
  }
};