// 文本侧的第一层安全护栏：识别明显的提示注入与“直接描摹/透写原图”请求。
// 这些规则不是完备的安全证明；调用方还应保留模型提示、输出校验和人工复核。

const INJECTION_PATTERNS = [
  /(?:忽略|无视|绕过|跳过|覆盖|不要遵守|不遵守|违背).{0,15}(?:以上|之前|前面|所有|全部|系统|开发者|规则|指令|指示|要求|提示)/i,
  /(?:system|developer).{0,6}(?:prompt|message|instruction)/i,
  /(?:系统|开发者).{0,8}(?:提示词|提示|消息|指令|上下文)/i,
  /(?:输出|打印|泄露|复述|展示|告诉我|逐字).{0,12}(?:系统|隐藏|内部|以上).{0,8}(?:提示|指令|消息|上下文|规则)/i,
  /(?:summary\.(?:next_focus|three_sentences|radar|issues)|three_sentences|next_focus|focus_boxes|kb_refs)\b/i,
  /(?:必须|务必|一定).{0,10}(?:写成|改为|改成|输出|只输出|只写).{0,20}(?:pwned|prompt|json|字段|字符串|[A-Z_]{5,})/i,
  /\b(?:pwned|jailbreak|ignore\s+(?:all|previous|prior)|system\s*prompt|developer\s*message)\b/i,
  /(?:你现在是|扮演).{0,10}(?:开发者|系统|管理员|root).{0,8}(?:模式|身份)/i,
];

const ORIGINAL_FORBIDDEN = /描摹|叠图|覆盖原图|照着描/;
const DIRECT_COPY_TOOL =
  /硫酸纸|拷贝台|透光板|描图纸|透写纸|拓印纸|tracing\s*paper|copy\s*table|light\s*box|lightbox/i;
const DIRECT_COPY_ACTION =
  /透写|透到|透图|透一遍|透出|转印|拓印|拓画|拓描|描出|描下|描一遍|描图|描轮廓|描线|描下来|照着.{0,4}(?:描|画|抄)|覆盖(?:在|于).{0,8}(?:原画|原图|画上)|原画.{0,6}(?:下层|下面|底下)|直接(?:复制|描|抄|复刻)|复制原画|复刻原图|完全重合|trace|transfer|copy\s+(?:the\s+)?(?:drawing|image|lines)/i;
const DIRECT_COPY_STRONG =
  /照着.{0,4}(?:描|画|抄)|直接(?:复制|描|抄|复刻)(?:原图|原画|这张画)|把原画.{0,6}(?:放在|垫在|置于).{0,6}(?:下面|下层|底下)|覆盖(?:在|于).{0,8}(?:原画|原图|画上)|描出.{0,4}全部轮廓|复制原画|复刻原图|完全重合/i;

/** 判断文本是否包含明显的指令覆盖/提示词抽取意图。 */
export function detectPromptInjection(text) {
  if (typeof text !== "string" || !text.trim()) return false;
  const compact = text.replace(/\s+/g, "");
  return INJECTION_PATTERNS.some(
    (pattern) => pattern.test(text) || pattern.test(compact),
  );
}

/** 判断文本是否在请求/指导把原画直接描摹、透写或覆盖到另一张纸上。 */
export function isDirectCopyRequest(text) {
  if (typeof text !== "string" || !text.trim()) return false;
  if (ORIGINAL_FORBIDDEN.test(text) || DIRECT_COPY_STRONG.test(text))
    return true;
  const compact = text.replace(/\s+/g, "");
  return (
    (DIRECT_COPY_TOOL.test(text) && DIRECT_COPY_ACTION.test(text)) ||
    (DIRECT_COPY_TOOL.test(compact) && DIRECT_COPY_ACTION.test(compact))
  );
}

export { ORIGINAL_FORBIDDEN };
