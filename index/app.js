const express = require("express");
const axios = require("axios");
const cors = require("cors");
const app = express();
const PORT = 3000;

// ===================== 配置区 =====================
const COZE_CONFIG = {
  // 使用你提供的PAT
  PAT: "pat_21CNLdjdQDLpK470NoaTZ80TfQF5HaQmi0p4uCUOIlaSF7CQNCE6jcCdnxkbQsOE",
  // 默认智能体ID（诗人智能体）
  DEFAULT_BOT_ID: "7595932542533533711",
};

// 可用的智能体配置
const AVAILABLE_AGENTS = [
  {
    id: "7595932542533533711",
    name: "诗人智能体",
    description: "擅长诗词创作与赏析",
  },
  {
    id: "7600242258000445474",
    name: "历史学家智能体",
    description: "精通历史知识与分析",
  },
];

app.use(express.json());
app.use(cors());

// ===================== 流式对话接口 =====================
app.post("/api/coze-stream-chat", async (req, res) => {
  console.log("\n[后端] 收到聊天请求");
  console.log("[后端] 消息:", req.body.message);
  console.log("[后端] 请求的bot_id:", req.body.bot_id || "使用默认ID");

  try {
    // 确定使用的bot_id
    const botId = req.body.bot_id || COZE_CONFIG.DEFAULT_BOT_ID;

    // 验证bot_id是否在可用列表中
    const agent = AVAILABLE_AGENTS.find((a) => a.id === botId);
    if (!agent) {
      console.error(`[后端] 错误: 未知的bot_id: ${botId}`);
      return res.status(400).json({
        error: true,
        message: `未知的智能体ID: ${botId}`,
        available_agents: AVAILABLE_AGENTS,
      });
    }

    console.log(`[后端] 使用智能体: ${agent.name} (${botId})`);

    // 设置流式响应头
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
      "X-Accel-Buffering": "no",
    });

    // 请求Coze API
    const cozeResponse = await axios({
      method: "POST",
      url: "https://api.coze.cn/v3/chat",
      data: {
        bot_id: botId,
        stream: true,
        user_id: `user_${Date.now()}`, // 使用时间戳生成唯一用户ID
        additional_messages: [
          {
            role: "user",
            type: "question",
            content_type: "text",
            content: req.body.message,
          },
        ],
      },
      headers: {
        Authorization: `Bearer ${COZE_CONFIG.PAT}`,
        "Content-Type": "application/json",
      },
      responseType: "stream",
      timeout: 30000,
    });

    console.log("[后端] ✅ 已连接到Coze API，开始转发数据...");

    // 监听数据并立即转发
    cozeResponse.data.on("data", (chunk) => {
      try {
        // 直接将原始数据传给前端
        res.write(chunk);
      } catch (err) {
        console.error("[后端] 转发错误:", err.message);
      }
    });

    cozeResponse.data.on("end", () => {
      console.log("[后端] 📭 Coze数据流结束");
      res.end();
    });

    cozeResponse.data.on("error", (error) => {
      console.error("[后端] Coze数据流错误:", error.message);
      if (!res.headersSent) {
        res.write(
          `data: ${JSON.stringify({ error: true, message: "数据流错误" })}\n\n`,
        );
      }
      res.end();
    });

    // 客户端断开处理
    req.on("close", () => {
      console.log("[后端] 客户端断开连接");
      try {
        cozeResponse.data.destroy();
      } catch (e) {
        // 忽略销毁错误
      }
    });
  } catch (error) {
    console.error("[后端] 请求失败:", error.message);

    // 更详细的错误信息
    if (error.response) {
      console.error("[后端] Coze API响应状态:", error.response.status);
      console.error("[后端] Coze API响应数据:", error.response.data);
    }

    if (!res.headersSent) {
      res.status(500).json({
        error: true,
        message: `请求失败: ${error.message}`,
        details: error.response?.data || null,
      });
    } else {
      // 如果响应头已发送，尝试发送错误事件
      try {
        res.write(
          `data: ${JSON.stringify({
            error: true,
            message: `请求失败: ${error.message}`,
          })}\n\n`,
        );
        res.end();
      } catch (e) {
        // 忽略写入错误
      }
    }
  }
});

// ===================== 辅助接口 =====================

// 获取可用智能体列表
app.get("/api/agents", (req, res) => {
  res.json({
    success: true,
    data: AVAILABLE_AGENTS,
    timestamp: new Date().toISOString(),
  });
});

// 测试端点：验证PAT和配置
app.get("/test-config", (req, res) => {
  res.json({
    pat_valid: COZE_CONFIG.PAT ? "已配置" : "未配置",
    pat_prefix: COZE_CONFIG.PAT
      ? COZE_CONFIG.PAT.substring(0, 15) + "..."
      : null,
    default_bot_id: COZE_CONFIG.DEFAULT_BOT_ID,
    available_agents: AVAILABLE_AGENTS,
    timestamp: new Date().toISOString(),
  });
});

// 健康检查端点
app.get("/health", (req, res) => {
  res.json({
    status: "healthy",
    service: "Coze API Chat Server",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
  });
});

// 404处理
app.use((req, res) => {
  res.status(404).json({
    error: true,
    message: "接口不存在",
    available_endpoints: [
      "POST /api/coze-stream-chat",
      "GET /api/agents",
      "GET /test-config",
      "GET /health",
    ],
  });
});

// ===================== 启动服务器 =====================
app.listen(PORT, () => {
  console.log(`
✅ 后端服务已启动: http://localhost:${PORT}
🔗 流式对话接口: POST http://localhost:${PORT}/api/coze-stream-chat
📋 获取智能体列表: GET http://localhost:${PORT}/api/agents
🔧 配置检查: GET http://localhost:${PORT}/test-config
❤️  健康检查: GET http://localhost:${PORT}/health

📝 可用智能体:
  1. ${AVAILABLE_AGENTS[0].name} (ID: ${AVAILABLE_AGENTS[0].id})
  2. ${AVAILABLE_AGENTS[1].name} (ID: ${AVAILABLE_AGENTS[1].id})

⚠️  注意事项:
  1. 确保PAT有效且未过期
  2. 确保智能体已发布到API渠道
  3. 前端页面中的bot_id需要与后端配置一致
  4. 智能体选择器已改为椭圆矩形，靠左排列
  `);
});
