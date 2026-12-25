// 必须最先加载 .env，保证后续模块读取到的 process.env 已就绪
import './env';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { withPwa } from "@vite-pwa/vitepress";
import { defineConfig } from "vitepress";
import themeConfig from "./themeConfig";
import { pwa } from '../script/pwa';
import { head, title, socialTitle, description } from './head';

const SITE_URL = 'https://fe.azhubaby.com';
const DOCS_DIR = resolve(process.cwd(), 'docs');
const links = []

// vitepress 的 lastUpdated 会为每个 md 单独 spawn 一次 git log，
// 400+ 文件并发会耗尽构建沙箱（EdgeOne）的文件描述符（EMFILE 崩溃）。
// 改为启动时一次性批量获取各文件的最后提交时间，再经 transformPageData 注入。
// git log 按时间倒序，文件首次出现即最近一次提交。
function collectLastUpdated() {
    const map = new Map()
    try {
        const out = execFileSync(
            'git',
            ['-c', 'core.quotePath=false', 'log', '--pretty=format:%at', '--name-only', '--', 'docs'],
            { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }
        )
        let ts = 0
        for (const line of out.split('\n')) {
            const s = line.trim()
            if (!s) continue
            if (/^\d+$/.test(s)) {
                ts = Number(s) * 1000
            } else if (s.startsWith('docs/')) {
                const rel = s.slice(5)
                if (!map.has(rel)) map.set(rel, ts)
            }
        }
    } catch {
        // 无 git 环境（如浅克隆外的纯导出目录）时静默降级，页面不显示更新时间
    }
    return map
}

const lastUpdatedMap = collectLastUpdated()

function buildCanonicalUrl(relativePath) {
    if (!relativePath || relativePath === 'index.md') return `${SITE_URL}/`
    const normalized = relativePath
        .replace(/(^|\/)index\.md$/, '$1')
        .replace(/\.md$/, '.html')
    const encoded = normalized
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/')
    return `${SITE_URL}/${encoded}`
}

function extractPageDescription(relativePath, pageTitle) {
    if (!relativePath || relativePath === 'index.md') return description
    try {
        const raw = readFileSync(resolve(DOCS_DIR, relativePath), 'utf8')
        const body = raw
            .replace(/^---[\s\S]*?---\s*/m, '')
            .replace(/```[\s\S]*?```/g, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
            .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
            .replace(/^#{1,6}\s+.*$/gm, ' ')
            .replace(/^>\s?/gm, '')
            .replace(/[`*_~|]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
        const label = pageTitle && pageTitle !== title ? `${pageTitle} — ${title}` : title
        if (!body) {
            return `${label}：前端知识体系与面试核心笔记，系统整理关键概念、实现原理与高频考点。`
        }
        const prefix = pageTitle && !body.startsWith(pageTitle) ? `${pageTitle}：` : ''
        const combined = `${prefix}${body}`
        if (combined.length >= 60) {
            return combined.length > 150 ? `${combined.slice(0, 149)}…` : combined
        }
        return `${combined} — ${title}前端知识体系与面试笔记。`
    } catch {
        return description
    }
}

export default withPwa(
    defineConfig({
        title,
        description,
        head,
        markdown: {
            // theme: 'dracula',
            math: true,
            codeTransformers: [
                // We use `[!!code` in demo to prevent transformation, here we revert it back.
                {
                    postprocess(code) {
                        return code.replace(/\[\!\!code/g, '[!code')
                    }
                }
            ]
        },

        themeConfig,

        pwa,
        sitemap: {
            hostname: 'https://fe.azhubaby.com',
            transformItems(items) {
                return items.filter((item) => !item.url.includes('migration'))
            }
        },
        // 关闭 vitepress 逐页 git log，改用上方批量收集 + transformPageData 注入
        lastUpdated: false,
        transformPageData(pageData) {
            const updates = {}
            const ts = lastUpdatedMap.get(pageData.relativePath)
            if (ts) updates.lastUpdated = ts
            if (!pageData.frontmatter?.description && pageData.relativePath !== '404.md') {
                updates.description = extractPageDescription(pageData.relativePath, pageData.title)
            }
            return updates
        },
        transformHead({ pageData }) {
            if (pageData.isNotFound || pageData.relativePath === '404.md') return []
            const canonicalUrl = buildCanonicalUrl(pageData.relativePath)
            const pageTitle =
                pageData.relativePath === 'index.md'
                    ? socialTitle
                    : pageData.title
                        ? `${pageData.title} | ${title}`
                        : socialTitle
            const pageDesc = pageData.description || description
            return [
                ['link', { rel: 'canonical', href: canonicalUrl }],
                ['meta', { property: 'og:url', content: canonicalUrl }],
                ['meta', { property: 'og:title', content: pageTitle }],
                ['meta', { property: 'og:description', content: pageDesc }],
                ['meta', { property: 'twitter:title', content: pageTitle }],
                ['meta', { property: 'twitter:description', content: pageDesc }],
            ]
        },
        // sitemap https://github.com/vuejs/vitepress/issues/520
        // https://github.com/maomao1996/daily-notes/issues/39
        transformHtml: (_, id, { pageData }) => {
            if (!/[\\/]404\.html$/.test(id))
                links.push({
                    // you might need to change this if not using clean urls mode
                    url: pageData.relativePath.replace(/((^|\/)index)?\.md$/, '$2'),
                    lastmod: pageData.lastUpdated
                })
        },
    })
);
