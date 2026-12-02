/**
 * 飞书群自定义机器人卡片通知（借鉴 mdldm-maitian 的飞书卡片播报能力）
 */
export async function sendFeishuCard(options: {
  webhookUrl: string;
  title: string;
  subtitle?: string;
  markdownLines: string[];
  accentColor?: 'blue' | 'green' | 'orange' | 'purple' | 'carmine';
}): Promise<{ ok: boolean; message: string }> {
  const url = (options.webhookUrl || '').trim();
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('请先在「系统设置」中填入有效的飞书群机器人 Webhook 地址');
  }

  const body = {
    msg_type: 'interactive',
    card: {
      config: { wide_screen_mode: true },
      header: {
        template: options.accentColor || 'blue',
        title: {
          tag: 'plain_text',
          content: options.title,
        },
        ...(options.subtitle
          ? {
              subtitle: {
                tag: 'plain_text',
                content: options.subtitle,
              },
            }
          : {}),
      },
      elements: [
        {
          tag: 'markdown',
          content: options.markdownLines.join('\n'),
        },
        {
          tag: 'note',
          elements: [
            {
              tag: 'plain_text',
              content: `EasyWrite 易写中控台 · ${new Date().toLocaleString('zh-CN')}`,
            },
          ],
        },
      ],
    },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`飞书推送失败 (${res.status}): ${text.slice(0, 200)}`);
  }

  try {
    const parsed = JSON.parse(text) as { code?: number; StatusCode?: number; msg?: string };
    const code = parsed.code ?? parsed.StatusCode ?? 0;
    if (code !== 0) {
      throw new Error(`飞书返回错误码 ${code}: ${parsed.msg || text}`);
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('飞书返回错误码')) throw err;
  }

  return { ok: true, message: '已发送飞书数据/发布卡片通知' };
}
