import Conversation from "../models/Conversation.js";
import Connection from "../models/Connection.js";
import Block from "../models/Block.js";

export const createOrGetConversation = async (req, res, next) => {
  try {
    const currentUserId = req.userId;
    const { otherUserId } = req.body;

    if (!otherUserId) {
      return res.status(400).json({
        success: false,
        message: "Other user ID is required.",
      });
    }

    const blocked = await Block.findOne({
      $or: [
        { blockerId: currentUserId, blockedId: otherUserId },
        { blockerId: otherUserId, blockedId: currentUserId },
      ],
    });

    if (blocked) {
      return res.status(403).json({
        success: false,
        message: "Blocked users cannot chat.",
      });
    }

    const connection = await Connection.findOne({
      $or: [
        { user1: currentUserId, user2: otherUserId },
        { user1: otherUserId, user2: currentUserId },
      ],
    });

    if (!connection) {
      return res.status(403).json({
        success: false,
        message: "You can only chat with connected partners.",
      });
    }

    let conversation = await Conversation.findOne({
      participants: {
        $all: [currentUserId, otherUserId],
      },
    }).populate("participants", "username email");

    if (!conversation) {
      const created = await Conversation.create({
        participants: [currentUserId, otherUserId],
      });
      conversation = await Conversation.findById(created._id).populate(
        "participants",
        "username email"
      );
    }

    return res.status(200).json({
      success: true,
      conversation,
    });
  } catch (error) {
    next(error);
  }
};

export const getUserConversations = async (req, res, next) => {
  try {
    const conversations = await Conversation.find({
      participants: req.userId,
    })
      .populate("participants", "username email")
      .sort({ updatedAt: -1 });

    res.status(200).json({
      success: true,
      conversations,
    });
  } catch (error) {
    next(error);
  }
};

export const getConversationById = async (req, res, next) => {
  try {
    const conversation = await Conversation.findById(req.params.id).populate(
      "participants",
      "username email"
    );

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found.",
      });
    }

    const isParticipant = conversation.participants.some(
      (participant) =>
        (participant._id || participant).toString() === req.userId.toString()
    );

    if (!isParticipant) {
      return res.status(403).json({
        success: false,
        message: "You are not part of this conversation.",
      });
    }

    res.status(200).json({
      success: true,
      conversation,
    });
  } catch (error) {
    next(error);
  }
};