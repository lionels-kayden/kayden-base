import "server-only";
import { generateText } from "ai";
import { getAIModel } from "@/lib/ai/gateway";
import { createAdminClient } from "@/lib/supabase/server";
import { parseVietnameseMoney, parseVietnameseNaturalInput } from "@/lib/nlp/vi-parser";
import { convertCurrency } from "@/lib/currency/exchange-rate";
import { isModuleLockedForUser } from "@/lib/security/module-lock";
import { MultiIntentParsedActionSchema } from "./schemas";
import {
  MultiIntentParsedAction,
  MultiIntentExecutionResult,
  CurrencyCode,
  TaskPriority,
  TransactionType,
} from "@/types/database.types";
import { format, addHours, addDays } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";

/**
 * Splits a compound Vietnamese voice transcript into multiple atomic actions.
 * Prioritizes high-speed Gemini/GPT NLP via AI Gateway, with an intelligent
 * regex and rule-based deterministic fallback.
 */
export async function parseMultiIntentVoiceCommand(
  userId: string,
  transcript: string
): Promise<MultiIntentParsedAction[]> {
  const cleaned = transcript.trim();
  if (!cleaned) return [];

  // 1. Attempt AI Gateway Parsing
  try {
    const aiResolution = await getAIModel(userId, "fast_nlp");
    const nowIso = new Date().toISOString();

    const systemPrompt = `Bạn là trợ lý AI cao cấp chuyên phân tích các khẩu lệnh tiếng Việt phức hợp (nhiều ý định cùng lúc).
Nhiệm vụ của bạn là bóc tách câu lệnh thành một mảng JSON các hành động nguyên tử (atomic actions) chính xác.
Thời điểm hiện tại: ${nowIso}.

Các loại hành động hỗ trợ (type):
1. 'finance_expense': Ghi chép chi tiêu/thu nhập. (Cần amount số nguyên VND, category_name, note).
2. 'board_card': Tạo thẻ công việc dự án hoặc nhiệm vụ. (Cần card_title, priority: 'urgent'|'high'|'medium'|'low', due_date ISO nếu có, project_name nếu có).
3. 'calendar_event': Lên lịch hẹn, sự kiện. (Cần event_title, start_time ISO, end_time ISO, location nếu có).
4. 'habit_checkin': Điểm danh/đánh dấu thói quen (uống nước, đọc sách, tập thể dục...). (Cần habit_title, count).
5. 'quick_note': Ghi chú ý tưởng, suy nghĩ nhanh. (Cần note_title, note_content, tags).

Chỉ trả về JSON ARRAY hợp lệ duy nhất, KHÔNG viết thêm bất kỳ lời dẫn nào. Ví dụ mẫu:
[
  {
    "id": "act_1",
    "type": "finance_expense",
    "summary": "Chi tiêu 45.000 đ cho Ăn trưa",
    "confidence": 0.95,
    "payload": { "amount": 45000, "currency": "VND", "category_name": "Ăn uống", "note": "Ăn trưa cơm tấm" }
  },
  {
    "id": "act_2",
    "type": "board_card",
    "summary": "Tạo task 'Nộp báo cáo quý 3'",
    "confidence": 0.9,
    "payload": { "card_title": "Nộp báo cáo quý 3", "priority": "high", "due_date": "${format(addDays(new Date(), 1), "yyyy-MM-dd'T'17:00:00.000'Z'")}" }
  }
]`;

    const aiRes = await generateText({
      model: aiResolution.model,
      system: systemPrompt,
      prompt: `Phân tích khẩu lệnh sau: "${cleaned}"`,
      temperature: 0.1,
    });

    const rawOutput = aiRes.text.trim();
    const jsonMatch = rawOutput.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const validatedActions: MultiIntentParsedAction[] = [];
        for (let idx = 0; idx < parsed.length; idx++) {
          const candidate = {
            ...parsed[idx],
            id: parsed[idx]?.id || `ai_action_${Date.now()}_${idx}`,
            confidence: parsed[idx]?.confidence ?? 0.9,
          };
          const check = MultiIntentParsedActionSchema.safeParse(candidate);
          if (check.success) {
            validatedActions.push(check.data as MultiIntentParsedAction);
          }
        }
        if (validatedActions.length > 0) {
          return validatedActions;
        }
      }
    }
  } catch (err: any) {
    console.warn("[VoiceIntentRouter] AI NLP failed or unconfigured, using deterministic fallback:", err.message);
  }

  // 2. Deterministic Rule-Based Fallback
  return fallbackDeterministicParse(cleaned);
}

/**
 * Deterministic tokenizer for compound Vietnamese expressions.
 */
function fallbackDeterministicParse(transcript: string): MultiIntentParsedAction[] {
  // Split on conjunctions and punctuation using Unicode word boundaries so Vietnamese words
  // and decimal/thousand numbers (150.000đ, 1.5 triệu) are never split mid-token.
  const segments = transcript
    .split(
      /\s*(?:,\s*|(?<!\d)\.(?!\d)\s*|;\s*|\n+|(?<![\p{L}\p{N}_])(?:và|rồi|sau\s+đó|đồng\s+thời|note\s+thêm|tạo\s+thêm)(?![\p{L}\p{N}_]))\s*/iu
    )
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const actions: MultiIntentParsedAction[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const moneyParsed = parseVietnameseMoney(seg);
    const naturalParsed = parseVietnameseNaturalInput(seg);

    // Rule 1: Finance expense / income check — MUST have a positive parsed monetary amount
    // so unpriced phrases like "uống nước 2 cốc" are never misclassified as 50k expenses.
    if (moneyParsed && moneyParsed.amount > 0) {
      const amount = moneyParsed.amount;
      const isIncome =
        /(?<![\p{L}\p{N}_])(lương|thưởng|thu\s+nhập|nhận\s+tiền|hoàn\s+tiền|bán\s+được|được\s+trả)(?![\p{L}\p{N}_])/iu.test(
          seg
        );
      let category = isIncome ? "Lương & Thưởng" : "Ăn uống";
      if (!isIncome) {
        if (/xăng|xe|xe máy|ô tô|grab/i.test(seg)) category = "Di chuyển";
        else if (/cafe|cà phê|trà sữa|xem phim/i.test(seg)) category = "Giải trí";
        else if (/mua|sắm|áo|quần|shopee/i.test(seg)) category = "Mua sắm";
        else if (/học|sách|khóa học/i.test(seg)) category = "Học tập";
        else if (/điện|nước|internet|thuê nhà/i.test(seg)) category = "Hóa đơn & Tiện ích";
      }

      actions.push({
        id: `det_fin_${Date.now()}_${i}`,
        type: "finance_expense",
        summary: `${isIncome ? "Thu nhập" : "Chi tiêu"} ${amount.toLocaleString("vi-VN")} đ (${category})`,
        confidence: 0.9,
        payload: {
          amount,
          currency: "VND",
          category_name: category,
          note: naturalParsed.cleanedDescription || seg,
          transaction_type: isIncome ? "income" : "expense",
        },
      });
      continue;
    }

    // Rule 2: Habit check-in check
    if (
      /(?:uống nước|đọc sách|tập gym|chạy bộ|thiền|ngủ sớm|thói quen|checkin|tick|điểm danh)/i.test(
        seg
      )
    ) {
      let habitTitle = "Uống nước";
      let count = 1;
      if (/đọc sách/i.test(seg)) habitTitle = "Đọc sách";
      else if (/tập gym|gym/i.test(seg)) habitTitle = "Tập gym";
      else if (/chạy bộ/i.test(seg)) habitTitle = "Chạy bộ";
      else if (/thiền/i.test(seg)) habitTitle = "Ngồi thiền";

      const countMatch = seg.match(/(\d+)\s*(?:cốc|ly|trang|phút|km|lần)/i);
      if (countMatch) {
        count = Math.max(1, parseInt(countMatch[1], 10));
      }

      actions.push({
        id: `det_habit_${Date.now()}_${i}`,
        type: "habit_checkin",
        summary: `Điểm danh thói quen: ${habitTitle} (+${count})`,
        confidence: 0.85,
        payload: {
          habit_title: habitTitle,
          count,
        },
      });
      continue;
    }

    // Rule 3: Calendar event check
    if (
      /(?:họp|gặp|lịch|gặp gỡ|hẹn|call|meet)\s+/i.test(seg) ||
      /(?:lúc\s+\d+|ngày mai|chiều nay|sáng nay|hôm nay)/i.test(seg)
    ) {
      const startTime = naturalParsed.date
        ? naturalParsed.date.toISOString()
        : addHours(new Date(), 2).toISOString();
      const endTime = addHours(new Date(startTime), 1).toISOString();

      actions.push({
        id: `det_cal_${Date.now()}_${i}`,
        type: "calendar_event",
        summary: `Lên lịch hẹn: "${seg}"`,
        confidence: 0.8,
        payload: {
          event_title: naturalParsed.cleanedDescription || seg,
          start_time: startTime,
          end_time: endTime,
        },
      });
      continue;
    }

    // Rule 4: Board Card / Task check
    if (
      /(?:task|thẻ|làm|fix|nộp|báo cáo|công việc|xong|viết|gửi|kiểm tra)/i.test(
        seg
      )
    ) {
      let priority: TaskPriority = "medium";
      if (/gấp|khẩn cấp|ngay|urgent/i.test(seg)) priority = "urgent";
      else if (/quan trọng|high/i.test(seg)) priority = "high";

      actions.push({
        id: `det_card_${Date.now()}_${i}`,
        type: "board_card",
        summary: `Tạo công việc: "${seg}"`,
        confidence: 0.8,
        payload: {
          card_title: naturalParsed.cleanedDescription || seg,
          priority,
          due_date: naturalParsed.date ? naturalParsed.date.toISOString() : undefined,
        },
      });
      continue;
    }

    // Rule 5: Quick Note (Default fallback)
    actions.push({
      id: `det_note_${Date.now()}_${i}`,
      type: "quick_note",
      summary: `Ghi chú nhanh: "${seg.slice(0, 40)}..."`,
      confidence: 0.75,
      payload: {
        note_title: seg.slice(0, 50),
        note_content: seg,
        tags: ["voice_memo", "quick"],
      },
    });
  }

  return actions;
}

/**
 * Executes a list of parsed multi-intent actions against Supabase database.
 */
export async function executeMultiIntentActions(
  userId: string,
  actions: MultiIntentParsedAction[],
  options?: { source?: "web" | "telegram_webhook" }
): Promise<MultiIntentExecutionResult[]> {
  const supabase = createAdminClient();
  const results: MultiIntentExecutionResult[] = [];
  const isTelegramWebhook = options?.source === "telegram_webhook";

  const { data: profileRow } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("id", userId)
    .single();
  const tz = profileRow?.timezone || DEFAULT_TIMEZONE;

  for (const action of actions) {
    try {
      switch (action.type) {
        case "finance_expense": {
          if (!isTelegramWebhook) {
            const financeLocked = await isModuleLockedForUser(userId, "finance");
            if (financeLocked) {
              results.push({
                actionId: action.id,
                type: action.type,
                success: false,
                message: "Phân hệ Tài chính đang khóa PIN. Vui lòng mở khóa trước khi ghi nhận giao dịch.",
                error: "Finance module locked",
              });
              break;
            }
          }

          const {
            amount = 0,
            currency = "VND",
            category_name = "Ăn uống",
            note = "",
            transaction_type = "expense",
          } = action.payload;

          if (!amount || amount <= 0) {
            results.push({
              actionId: action.id,
              type: action.type,
              success: false,
              message: "Số tiền giao dịch phải lớn hơn 0",
              error: "Invalid transaction amount",
            });
            break;
          }

          if (isTelegramWebhook && amount > 1_000_000_000) {
            results.push({
              actionId: action.id,
              type: action.type,
              success: false,
              message: "Số tiền vượt giới hạn giao dịch nhanh qua Telegram (tối đa 1.000.000.000).",
              error: "Telegram transaction amount limit exceeded",
            });
            break;
          }

          // Find default wallet
          const { data: wallets } = await supabase
            .from("wallets")
            .select("id, currency, balance")
            .eq("user_id", userId)
            .eq("is_archived", false)
            .order("is_default", { ascending: false })
            .limit(1);

          const defaultWallet = wallets?.[0];
          if (!defaultWallet) {
            results.push({
              actionId: action.id,
              type: action.type,
              success: false,
              message: "Chưa có ví tiền nào để ghi nhận giao dịch",
              error: "No active wallet found",
            });
            break;
          }

          const txType: TransactionType =
            transaction_type === "income" || transaction_type === "expense"
              ? transaction_type
              : "expense";
          const txCurrency = (currency || "VND") as CurrencyCode;
          const walletCurrency = (defaultWallet.currency || "VND") as CurrencyCode;

          // Compute accurate VND and wallet-currency conversions
          const vndConv = await convertCurrency(amount, txCurrency, "VND");
          const walletConv =
            txCurrency === walletCurrency
              ? { convertedAmount: amount }
              : await convertCurrency(amount, txCurrency, walletCurrency);

          // Find matching category scoped to user + system categories and txType
          let categoryId: string | null = null;
          const safeCat = category_name.replace(/[%_,()]/g, "").trim();
          if (safeCat) {
            const { data: categories } = await supabase
              .from("finance_categories")
              .select("id")
              .eq("type", txType)
              .or(`is_system.eq.true,user_id.eq.${userId}`)
              .ilike("name", `%${safeCat}%`)
              .limit(1);

            if (categories && categories.length > 0) {
              categoryId = categories[0].id;
            }
          }

          const { data: tx, error: txErr } = await supabase
            .from("transactions")
            .insert({
              user_id: userId,
              wallet_id: defaultWallet.id,
              category_id: categoryId,
              type: txType,
              amount: walletConv.convertedAmount,
              currency: walletCurrency,
              exchange_rate_to_vnd:
                walletCurrency === "VND"
                  ? 1
                  : walletConv.convertedAmount > 0
                    ? vndConv.convertedAmount / walletConv.convertedAmount
                    : vndConv.rate,
              amount_in_vnd: vndConv.convertedAmount,
              note: note || action.summary,
              transaction_date: new Date().toISOString(),
            })
            .select("id")
            .single();

          if (txErr) throw txErr;

          results.push({
            actionId: action.id,
            type: action.type,
            success: true,
            message: `Đã ghi nhận ${txType === "income" ? "thu nhập" : "chi tiêu"} ${amount.toLocaleString("vi-VN")} ${txCurrency} thành công`,
            data: tx,
          });
          break;
        }

        case "board_card": {
          const {
            card_title = "Nhiệm vụ mới",
            card_description = "",
            priority = "medium",
            due_date,
            project_id,
            project_name,
            list_id,
          } = action.payload;

          // Resolve target project among owned + writable member projects (exclude viewer role)
          const [ownedRes, memberRes] = await Promise.all([
            supabase
              .from("projects")
              .select("id, name")
              .eq("owner_id", userId)
              .eq("is_archived", false),
            supabase
              .from("project_members")
              .select("project_id")
              .eq("user_id", userId)
              .in("role", ["owner", "admin", "editor", "member"]),
          ]);

          const memberIds = (memberRes.data || []).map((m) => m.project_id);
          let allProjects = ownedRes.data || [];
          if (memberIds.length > 0) {
            const { data: sharedProjs } = await supabase
              .from("projects")
              .select("id, name")
              .in("id", memberIds)
              .eq("is_archived", false);
            const seen = new Set(allProjects.map((p) => p.id));
            for (const sp of sharedProjs || []) {
              if (!seen.has(sp.id)) allProjects.push(sp);
            }
          }

          let project = allProjects[0];
          if (project_id) {
            project = allProjects.find((p) => p.id === project_id) || project;
          } else if (project_name) {
            const needle = project_name.toLowerCase();
            project =
              allProjects.find((p) => p.name.toLowerCase().includes(needle)) || project;
          }

          if (project) {
            let targetBoardId: string | undefined;
            let targetListId: string | undefined = list_id;

            if (targetListId) {
              const { data: listRow } = await supabase
                .from("lists")
                .select("id, board_id, boards(project_id)")
                .eq("id", targetListId)
                .single();
              if (listRow && (listRow as any).boards?.project_id === project.id) {
                targetBoardId = listRow.board_id;
              } else {
                targetListId = undefined;
              }
            }

            if (!targetListId) {
              const { data: boards } = await supabase
                .from("boards")
                .select("id")
                .eq("project_id", project.id)
                .limit(1);

              targetBoardId = boards?.[0]?.id;

              if (targetBoardId) {
                const { data: lists } = await supabase
                  .from("lists")
                  .select("id")
                  .eq("board_id", targetBoardId)
                  .order("position", { ascending: true })
                  .limit(1);

                targetListId = lists?.[0]?.id;
              }
            }

            if (targetBoardId && targetListId) {
              const { data: card, error: cardErr } = await supabase
                .from("cards")
                .insert({
                  project_id: project.id,
                  board_id: targetBoardId,
                  list_id: targetListId,
                  creator_id: userId,
                  title: card_title,
                  description: card_description,
                  priority: priority as TaskPriority,
                  due_date: due_date || null,
                })
                .select("id")
                .single();

              if (!cardErr) {
                results.push({
                  actionId: action.id,
                  type: action.type,
                  success: true,
                  message: `Đã tạo thẻ "${card_title}" trong dự án ${project.name}`,
                  data: card,
                });
                break;
              }
            }
          }

          // Fallback to tasks table if boards are not created yet
          const { data: task, error: taskErr } = await supabase
            .from("tasks")
            .insert({
              user_id: userId,
              title: card_title,
              description: card_description,
              priority: priority as TaskPriority,
              due_date: due_date || null,
              status: "todo",
            })
            .select("id")
            .single();

          if (taskErr) throw taskErr;

          results.push({
            actionId: action.id,
            type: action.type,
            success: true,
            message: `Đã thêm nhiệm vụ: "${card_title}"`,
            data: task,
          });
          break;
        }

        case "calendar_event": {
          const start_time = action.payload.start_time || new Date().toISOString();
          const parsedStart = new Date(start_time);
          const safeStart = isNaN(parsedStart.getTime()) ? new Date() : parsedStart;
          const parsedEnd = action.payload.end_time
            ? new Date(action.payload.end_time)
            : null;
          const safeEnd =
            parsedEnd && !isNaN(parsedEnd.getTime()) && parsedEnd > safeStart
              ? parsedEnd
              : addHours(safeStart, 1);

          const {
            event_title = "Sự kiện mới",
            event_description,
            all_day = false,
            location,
          } = action.payload;

          const { data: event, error: eventErr } = await supabase
            .from("calendar_events")
            .insert({
              user_id: userId,
              title: event_title,
              description: event_description || `Tạo từ giọng nói: ${action.summary}`,
              start_time: safeStart.toISOString(),
              end_time: safeEnd.toISOString(),
              is_all_day: Boolean(all_day),
              location: location || null,
              color: "#3b82f6",
              sync_status: "local",
            })
            .select("id")
            .single();

          if (eventErr) throw eventErr;

          results.push({
            actionId: action.id,
            type: action.type,
            success: true,
            message: `Đã lên lịch "${event_title}" vào ${formatInTimeZone(safeStart, tz, "HH:mm dd/MM")}`,
            data: event,
          });
          break;
        }

        case "habit_checkin": {
          const { habit_title = "Uống nước", count = 1 } = action.payload;
          const incrementBy = Math.max(1, Number(count) || 1);
          const todayStr = formatInTimeZone(new Date(), tz, "yyyy-MM-dd");

          // Find matching habit
          const safeHabitTitle = habit_title.replace(/[%_,()]/g, "").trim();
          const { data: habits } = await supabase
            .from("habits")
            .select("id, title, target_count")
            .eq("user_id", userId)
            .eq("is_archived", false)
            .ilike("title", `%${safeHabitTitle}%`)
            .limit(1);

          let habitId = habits?.[0]?.id;

          if (!habitId) {
            const { data: newHabit, error: createHabitErr } = await supabase
              .from("habits")
              .insert({
                user_id: userId,
                title: habit_title,
                category: "health",
                target_count: incrementBy > 1 ? incrementBy : 1,
                unit: "lần",
                frequency: "daily",
              })
              .select("id")
              .single();

            if (createHabitErr) throw createHabitErr;
            habitId = newHabit?.id;
          }

          if (habitId) {
            // Read existing log for today and increment instead of overwriting
            const { data: existingLog } = await supabase
              .from("habit_logs")
              .select("id, count")
              .eq("habit_id", habitId)
              .eq("completed_date", todayStr)
              .maybeSingle();

            const nextCount = (existingLog?.count || 0) + incrementBy;

            const { data: log, error: logErr } = await supabase
              .from("habit_logs")
              .upsert(
                {
                  habit_id: habitId,
                  user_id: userId,
                  completed_date: todayStr,
                  count: nextCount,
                  note: "Điểm danh qua giọng nói",
                },
                { onConflict: "habit_id,completed_date" }
              )
              .select("id")
              .single();

            if (logErr) throw logErr;

            results.push({
              actionId: action.id,
              type: action.type,
              success: true,
              message: `Đã đánh dấu thói quen "${habit_title}" (+${incrementBy}, tổng hôm nay: ${nextCount})`,
              data: log,
            });
          }
          break;
        }

        case "quick_note": {
          const { note_title = "Ghi chú nhanh", note_content = "", tags = ["voice"] } =
            action.payload;

          const { data: note, error: noteErr } = await supabase
            .from("notes")
            .insert({
              user_id: userId,
              title: note_title,
              content: note_content || action.summary,
              note_type: "note",
              tags,
            })
            .select("id")
            .single();

          if (noteErr) throw noteErr;

          results.push({
            actionId: action.id,
            type: action.type,
            success: true,
            message: `Đã lưu ghi chú: "${note_title}"`,
            data: note,
          });
          break;
        }
      }
    } catch (err: any) {
      console.error(`[VoiceIntentRouter] Error executing action ${action.type}:`, err);
      results.push({
        actionId: action.id,
        type: action.type,
        success: false,
        message: `Lỗi thực hiện: ${err.message}`,
        error: err.message,
      });
    }
  }

  return results;
}

