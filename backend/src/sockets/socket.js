import Message from "../models/Message.js";
import Block from "../models/Block.js";
import Connection from "../models/Connection.js";

const initializeSocket = (io) => {
  console.log("Socket.IO initialized");

  io.on("connection", (socket) => {
    console.log("User connected:", socket.id);

    // Join a conversation room
    socket.on("joinConversation", (conversationId) => {
      if (!conversationId) return;
      const roomId = conversationId.toString();
      socket.join(roomId);

      console.log(`Socket ${socket.id} joined conversation ${roomId}`);
    });

    // Send and save message
    socket.on("sendMessage", async (messageData) => {
      try {
        const { conversationId, senderId, receiverId, text } = messageData || {};
        if (!conversationId || !senderId || !text || !text.trim()) {
          return socket.emit("chatError", {
            success: false,
            message: "Missing required message details.",
          });
        }

        if (receiverId) {
          // Check if either user has blocked the other
          const blocked = await Block.findOne({
            $or: [
              {
                blockerId: senderId,
                blockedId: receiverId,
              },
              {
                blockerId: receiverId,
                blockedId: senderId,
              },
            ],
          });

          if (blocked) {
            return socket.emit("chatError", {
              success: false,
              message: "Blocked users cannot chat.",
            });
          }

          const connection = await Connection.findOne({
            $or: [
              { user1: senderId, user2: receiverId },
              { user1: receiverId, user2: senderId },
            ],
          });

          if (!connection) {
            return socket.emit("chatError", {
              success: false,
              message: "You can only chat with connected partners.",
            });
          }
        }

        const roomId = conversationId.toString();

        // Save the message in MongoDB
        const savedMessage = await Message.create({
          conversationId,
          senderId,
          text: text.trim(),
        });

        // Send the saved message to everyone in the room
        io.to(roomId).emit("receiveMessage", savedMessage);
      } catch (error) {
        console.error("Error saving message:", error);
        socket.emit("chatError", {
          success: false,
          message: "Failed to send message.",
        });
      }
    });

    socket.on("disconnect", () => {
      console.log("User disconnected:", socket.id);
    });
  });
};

export default initializeSocket;