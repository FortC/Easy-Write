import fs from 'node:fs';
import path from 'node:path';
import type { WeChatApiConfig } from './types.js';

interface WeChatTokenResponse {
  access_token?: string;
  expires_in?: number;
  errcode?: number;
  errmsg?: string;
}

export async function getWeChatAccessToken(config: WeChatApiConfig): Promise<string> {
  if (!config.appId || !config.appSecret) {
    throw new Error('请先在设置中配置微信公众号的 AppID 与 AppSecret');
  }
  const url = `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(
    config.appId
  )}&secret=${encodeURIComponent(config.appSecret)}`;
  const res = await fetch(url);
  const data = (await res.json()) as WeChatTokenResponse;
  if (!data.access_token) {
    throw new Error(`获取微信 access_token 失败：${data.errmsg || data.errcode || '未知错误'}`);
  }
  return data.access_token;
}

async function uploadWeChatImage(accessToken: string, filePath: string): Promise<string> {
  const bytes = fs.readFileSync(filePath);
  const blob = new Blob([bytes], { type: 'image/png' });
  const form = new FormData();
  form.append('media', blob, path.basename(filePath));

  const res = await fetch(
    `https://api.weixin.qq.com/cgi-bin/media/uploadimg?access_token=${encodeURIComponent(accessToken)}`,
    {
      method: 'POST',
      body: form,
    }
  );
  const data = (await res.json()) as { url?: string; errcode?: number; errmsg?: string };
  if (!data.url) {
    throw new Error(`上传正文配图失败：${data.errmsg || data.errcode}`);
  }
  return data.url;
}

async function uploadWeChatThumb(accessToken: string, filePath: string): Promise<string> {
  const bytes = fs.readFileSync(filePath);
  const blob = new Blob([bytes], { type: 'image/png' });
  const form = new FormData();
  form.append('media', blob, path.basename(filePath));

  const res = await fetch(
    `https://api.weixin.qq.com/cgi-bin/material/add_material?access_token=${encodeURIComponent(
      accessToken
    )}&type=image`,
    {
      method: 'POST',
      body: form,
    }
  );
  const data = (await res.json()) as { media_id?: string; errcode?: number; errmsg?: string };
  if (!data.media_id) {
    throw new Error(`上传封面图素材失败：${data.errmsg || data.errcode}`);
  }
  return data.media_id;
}

/**
 * 通过微信公众号官方草稿箱 API（cgi-bin/draft/add）写入草稿箱
 */
export async function pushToWeChatOfficialDraft(options: {
  config: WeChatApiConfig;
  title: string;
  digest: string;
  htmlContent: string;
  coverImagePath?: string;
}): Promise<{ mediaId: string; uploadedImages: number }> {
  const token = await getWeChatAccessToken(options.config);
  let html = options.htmlContent;
  let uploadedImages = 0;

  // Replace local file image paths with official WeChat CDN URLs
  const imgMatches = Array.from(html.matchAll(/<img[^>]+src="([^"]+)"/gi));
  for (const m of imgMatches) {
    const src = m[1];
    const cleanPath = src.replace(/^file:\/\/\/?/i, '');
    if (fs.existsSync(cleanPath)) {
      const cdnUrl = await uploadWeChatImage(token, cleanPath);
      html = html.split(src).join(cdnUrl);
      uploadedImages++;
    }
  }

  let thumbMediaId = '';
  if (options.coverImagePath && fs.existsSync(options.coverImagePath)) {
    thumbMediaId = await uploadWeChatThumb(token, options.coverImagePath);
  }

  if (!thumbMediaId) {
    throw new Error(
      '微信公众号官方草稿箱 API 要求必须提供封面图（thumb_media_id）。请先为本文截取一张项目截图或指定封面图，或使用内置浏览器登录态同步。'
    );
  }

  const res = await fetch(
    `https://api.weixin.qq.com/cgi-bin/draft/add?access_token=${encodeURIComponent(token)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        articles: [
          {
            title: options.title.slice(0, 64),
            author: options.config.defaultAuthor || 'EasyWrite',
            digest: options.digest.slice(0, 120),
            content: html,
            thumb_media_id: thumbMediaId,
            need_open_comment: 1,
          },
        ],
      }),
    }
  );

  const data = (await res.json()) as { media_id?: string; errcode?: number; errmsg?: string };
  if (!data.media_id) {
    throw new Error(`写入微信公众号草稿箱失败：${data.errmsg || data.errcode}`);
  }

  return { mediaId: data.media_id, uploadedImages };
}
