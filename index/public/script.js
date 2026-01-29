/**
 * Coze API 智能助手 - 前端控制脚本
 * 支持多智能体选择和停止响应功能
 */

// 配置
const CONFIG = {
  API_BASE_URL: "http://localhost:3000",
  MAX_RETRY: 3,
  TYPING_DELAY: 100,
  STATUS_UPDATE_INTERVAL: 1000,
};

// 全局状态
const APP_STATE = {
  currentBot: "李白", // 默认智能体
  currentChatId: null, // 当前对话ID（用于取消功能）
  currentConversationId: null, // 当前会话ID
  abortController: null,
  isProcessing: false,
  retryCount: 0,
  botList: [], // 从后端加载的智能体列表
};

// DOM元素引用
const elements = {
  chatHistory: document.getElementById("chatHistory"),
  userInput: document.getElementById("userInput"),
  sendButton: document.getElementById("sendButton"),
  stopButton: document.getElementById("stopButton"),
  botSelector: document.getElementById("botSelector"),
};

// 初始化
async function init() {
  await loadBots();
  setupEventListeners();
  updateUI();

  console.log("智能助手前端初始化完成，当前智能体:", APP_STATE.currentBot);
}

// 加载智能体列表
async function loadBots() {
  try {
    const response = await fetch(`${CONFIG.API_BASE_URL}/api/bots`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
    });

    if (response.ok) {
      const data = await response.json();
      if (data.code === 0 && data.data) {
        APP_STATE.botList = data.data;
        renderBotSelector();
      }
    }
  } catch (error) {
    console.error("加载智能体列表失败:", error);
    // 使用默认智能体列表
    APP_STATE.botList = [
      { name: "李白", id: "7595932542533533711" },
      { name: "杜甫", id: "1234567890123456781" },
      { name: "历史学家", id: "1234567890123456782" },
      { name: "哲学家", id: "1234567890123456783" },
      { name: "科学家", id: "1234567890123456784" },
      { name: "程序员", id: "1234567890123456785" },
    ];
    renderBotSelector();
  }
}

// 渲染智能体选择器
function renderBotSelector() {
  elements.botSelector.innerHTML = "";

  APP_STATE.botList.forEach((bot) => {
    const button = document.createElement("button");
    button.className = `bot-button ${bot.name === APP_STATE.currentBot ? "selected" : ""}`;
    button.textContent = bot.name;
    button.dataset.bot = bot.name;
    button.dataset.id = bot.id;

    button.addEventListener("click", () => {
      selectBot(bot.name);
    });

    elements.botSelector.appendChild(button);
  });
}

// 选择智能体
function selectBot(botName) {
  if (APP_STATE.isProcessing) {
    addSystemMessage("请先完成当前对话或停止后再切换智能体");
    return;
  }

  APP_STATE.currentBot = botName;

  // 重置对话ID（切换智能体时开始新的对话）
  APP_STATE.currentChatId = null;
  APP_STATE.currentConversationId = null;

  // 更新按钮状态
  document.querySelectorAll(".bot-button").forEach((button) => {
    button.classList.remove("selected");
    if (button.dataset.bot === botName) {
      button.classList.add("selected");
    }
  });

  addSystemMessage(`已切换至 ${botName} 智能体`);
  console.log("切换到智能体:", botName);
}

// 设置事件监听器
function setupEventListeners() {
  // 发送按钮点击事件
  elements.sendButton.addEventListener("click", sendMessage);

  // 停止按钮点击事件
  elements.stopButton.addEventListener("click", stopMessage);

  // 输入框回车事件
  elements.userInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!elements.sendButton.disabled) {
        sendMessage();
      }
    }
  });

  // 输入框输入事件
  elements.userInput.addEventListener("input", () => {
    elements.sendButton.disabled =
      !elements.userInput.value.trim() || APP_STATE.isProcessing;
  });
}

// 发送消息
async function sendMessage() {
  const message = elements.userInput.value.trim();
  if (!message || APP_STATE.isProcessing) return;

  // 重置状态
  resetAbortController();
  APP_STATE.isProcessing = true;
  APP_STATE.retryCount = 0;

  // 更新UI状态
  updateUIState("processing");
  addMessageToHistory(message, "user");
  elements.userInput.value = "";

  // 显示打字指示器
  showTypingIndicator();

  try {
    // 创建AbortController用于取消请求
    APP_STATE.abortController = new AbortController();

    // 发送请求到后端（包含当前选择的智能体）
    const response = await fetch(`${CONFIG.API_BASE_URL}/api/coze-chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        message: message,
        bot_name: APP_STATE.currentBot,
        // 如果需要支持连续对话，可以传递之前的chat_id
        // chat_id: APP_STATE.currentChatId
      }),
      signal: APP_STATE.abortController.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP错误: ${response.status}`);
    }

    const data = await response.json();
    hideTypingIndicator();

    // 处理响应
    handleApiResponse(data);
  } catch (error) {
    hideTypingIndicator();

    // 如果是用户主动取消，不显示错误
    if (error.name === "AbortError") {
      console.log("请求已被用户取消");
      return;
    }

    console.error("发送消息失败:", error);

    // 重试逻辑
    if (APP_STATE.retryCount < CONFIG.MAX_RETRY) {
      APP_STATE.retryCount++;
      console.log(`重试第 ${APP_STATE.retryCount} 次...`);
      setTimeout(sendMessage, 1000 * APP_STATE.retryCount);
      addSystemMessage(`请求失败，正在第 ${APP_STATE.retryCount} 次重试...`);
      return;
    }

    // 最终失败
    addMessageToHistory(`抱歉，请求失败：${error.message}`, "bot");
  } finally {
    if (APP_STATE.isProcessing) {
      APP_STATE.isProcessing = false;
      updateUIState("idle");
    }
  }
}

// 处理API响应
function handleApiResponse(data) {
  console.log("API响应:", data);

  // 根据返回代码处理
  switch (data.code) {
    case 0: // 成功
      if (data.reply) {
        addMessageToHistory(data.reply, "bot");
      }

      // 存储对话ID（用于取消功能）
      if (data.chat_id) {
        APP_STATE.currentChatId = data.chat_id;
      }
      if (data.conversation_id) {
        APP_STATE.currentConversationId = data.conversation_id;
      }
      break;

    case 1: // 一般错误
      addMessageToHistory(`抱歉，出错了：${data.msg}`, "bot");
      break;

    case 2: // 用户取消
      addSystemMessage("对话已按用户要求停止");
      break;

    default:
      addMessageToHistory(`未知错误：${JSON.stringify(data)}`, "bot");
  }

  APP_STATE.isProcessing = false;
  updateUIState("idle");
}

// 停止消息处理
async function stopMessage() {
  if (!APP_STATE.isProcessing) {
    return;
  }

  console.log("用户请求停止对话");

  // 1. 中断当前fetch请求
  if (APP_STATE.abortController) {
    APP_STATE.abortController.abort();
  }

  // 2. 隐藏打字指示器
  hideTypingIndicator();

  // 3. 发送取消请求到后端
  try {
    const cancelData = {};

    // 优先使用chat_id，如果没有则使用conversation_id
    if (APP_STATE.currentChatId) {
      cancelData.chat_id = APP_STATE.currentChatId;
    }

    // 如果conversation_id也存在，一并发送
    if (APP_STATE.currentConversationId) {
      cancelData.conversation_id = APP_STATE.currentConversationId;
    }

    // 如果没有对话ID，直接更新状态
    if (!cancelData.chat_id && !cancelData.conversation_id) {
      console.log("没有可取消的对话ID");
      addSystemMessage("对话已停止");
      APP_STATE.isProcessing = false;
      updateUIState("idle");
      return;
    }

    const response = await fetch(`${CONFIG.API_BASE_URL}/api/coze-cancel`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(cancelData),
    });

    const data = await response.json();
    console.log("取消响应:", data);

    if (data.code === 0) {
      addSystemMessage("对话已成功停止");
    } else if (data.code === 1) {
      addSystemMessage("停止对话失败：" + data.msg);
    }
  } catch (error) {
    console.error("发送取消请求失败:", error);
    addSystemMessage("停止对话时发生错误");
  }

  // 4. 更新状态
  APP_STATE.isProcessing = false;
  updateUIState("idle");
}

// 添加消息到历史记录
function addMessageToHistory(content, role) {
  const messageEl = document.createElement("div");
  messageEl.className = `message ${role}-message`;

  // 添加消息内容
  const contentEl = document.createElement("div");
  contentEl.className = "message-content";

  if (role === "bot") {
    // 添加智能体标识
    const headerEl = document.createElement("div");
    headerEl.className = "bot-message-header";
    headerEl.innerHTML = `
            <span class="bot-icon">🤖</span>
            <span class="bot-name">${APP_STATE.currentBot}</span>
        `;
    messageEl.appendChild(headerEl);
  }

  // 处理换行和链接
  const formattedContent = content
    .replace(/\n/g, "<br>")
    .replace(
      /(https?:\/\/[^\s]+)/g,
      '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>',
    );

  contentEl.innerHTML = formattedContent;
  messageEl.appendChild(contentEl);

  // 添加时间戳
  const timeEl = document.createElement("div");
  timeEl.className = "message-time";
  timeEl.textContent = new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  messageEl.appendChild(timeEl);

  elements.chatHistory.appendChild(messageEl);

  // 滚动到底部
  scrollToBottom();
}

// 添加系统消息
function addSystemMessage(content) {
  const systemEl = document.createElement("div");
  systemEl.className = "system-message";
  systemEl.innerHTML = `
        <div class="system-content">
            ${content}
        </div>
    `;

  elements.chatHistory.appendChild(systemEl);
  scrollToBottom();
}

// 显示打字指示器
function showTypingIndicator() {
  // 移除已存在的指示器
  hideTypingIndicator();

  const indicator = document.createElement("div");
  indicator.className = "message bot-message typing-indicator";
  indicator.id = "typingIndicator";
  indicator.innerHTML = `
        <div class="bot-message-header">
            <span class="bot-icon">🤖</span>
            <span class="bot-name">${APP_STATE.currentBot}</span>
        </div>
        <div class="typing-content">
            正在思考<span class="dot-flashing"></span>
        </div>
    `;

  elements.chatHistory.appendChild(indicator);
  scrollToBottom();
}

// 隐藏打字指示器
function hideTypingIndicator() {
  const indicator = document.getElementById("typingIndicator");
  if (indicator) {
    indicator.remove();
  }
}

// 滚动到底部
function scrollToBottom() {
  requestAnimationFrame(() => {
    elements.chatHistory.scrollTo({
      top: elements.chatHistory.scrollHeight,
      behavior: "smooth",
    });
  });
}

// 更新UI状态
function updateUIState(state) {
  switch (state) {
    case "idle":
      elements.sendButton.disabled = false;
      elements.sendButton.innerHTML = '<span class="button-text">发送</span>';
      elements.stopButton.disabled = true;
      elements.userInput.disabled = false;
      elements.userInput.placeholder = "输入您的问题...";
      elements.userInput.focus();
      break;

    case "processing":
      elements.sendButton.disabled = true;
      elements.sendButton.innerHTML = '<span class="button-text">处理中</span>';
      elements.stopButton.disabled = false;
      elements.userInput.disabled = true;
      elements.userInput.placeholder = "正在处理中...";
      break;

    case "error":
      elements.sendButton.disabled = false;
      elements.sendButton.innerHTML = '<span class="button-text">重试</span>';
      elements.stopButton.disabled = true;
      elements.userInput.disabled = false;
      elements.userInput.placeholder = "输入您的问题...";
      break;
  }
}

// 重置AbortController
function resetAbortController() {
  if (APP_STATE.abortController) {
    APP_STATE.abortController.abort();
    APP_STATE.abortController = null;
  }
}

// 更新UI
function updateUI() {
  elements.sendButton.disabled =
    !elements.userInput.value.trim() || APP_STATE.isProcessing;
  elements.stopButton.disabled = !APP_STATE.isProcessing;
  elements.userInput.placeholder = APP_STATE.isProcessing
    ? "正在处理中..."
    : "输入您的问题...";
}

// 页面加载完成后初始化
document.addEventListener("DOMContentLoaded", init);

// 添加键盘快捷键支持
document.addEventListener("keydown", (e) => {
  // Ctrl + K 聚焦输入框
  if ((e.ctrlKey || e.metaKey) && e.key === "k") {
    e.preventDefault();
    elements.userInput.focus();
  }

  // Esc 键停止当前对话
  if (e.key === "Escape" && APP_STATE.isProcessing) {
    stopMessage();
  }
});

// 添加窗口关闭前的确认
window.addEventListener("beforeunload", (e) => {
  if (APP_STATE.isProcessing) {
    e.preventDefault();
    e.returnValue = "对话正在进行中，确定要离开吗？";
  }
});
