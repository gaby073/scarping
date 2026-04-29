// backend/server.js
const express = require('express');
const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const cors = require('cors');

puppeteer.use(StealthPlugin());

const app = express();
app.use(cors());
app.use(express.json());

const randomDelay = async (min = 2000, max = 5000) => {
    const delay = Math.floor(Math.random() * (max - min + 1)) + min;
    return new Promise(resolve => setTimeout(resolve, delay));
};

const BLOCKED_DOMAINS = [
    'google.', 'goo.gl', 'youtube.', 'facebook.', 'instagram.',
    'twitter.', 'tiktok.', 'linkedin.', 'tokopedia.', 'shopee.',
    'bukalapak.', 'lazada.', 'blibli.', 'maps.', 'translate.',
    'support.', 'accounts.', 'business.google', 'wikipedia.'
];

const isValidWebsite = (url) => {
    if (!url) return false;
    return !BLOCKED_DOMAINS.some(d => url.includes(d));
};

const findWebsiteViaGoogle = async (browser, companyName) => {
    const searchPage = await browser.newPage();
    try {
        await searchPage.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
        const query = encodeURIComponent(`${companyName} website resmi`);
        await searchPage.goto(`https://www.google.com/search?q=${query}&hl=id&num=5`, { waitUntil: 'networkidle2', timeout: 15000 });
        await randomDelay(1500, 2500);

        const website = await searchPage.evaluate((blocked) => {
            const links = [...document.querySelectorAll('a[href^="http"]')];
            for (const a of links) {
                const href = a.href;
                if (!href) continue;
                if (blocked.some(d => href.includes(d))) continue;
                if (href.includes('/search?') || href.includes('webcache') || href.includes('&ved=')) continue;
                return href;
            }
            return '';
        }, BLOCKED_DOMAINS);

        return isValidWebsite(website) ? website : '';
    } catch (e) {
        return '';
    } finally {
        await searchPage.close();
    }
};

app.get('/api/scrape', async (req, res) => {
    const { keyword, cities } = req.query;

    if (!keyword || !cities) {
        return res.status(400).json({ error: 'Keyword dan kota diperlukan.' });
    }

    const cityList = cities.split(',').map(c => c.trim());

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    let browser;
    try {
        browser = await puppeteer.launch({
            headless: "new",
            args: ['--start-maximized', '--no-sandbox', '--disable-setuid-sandbox']
        });

        const page = await browser.newPage();
        await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');

        for (const city of cityList) {
            res.write(`data: ${JSON.stringify({ type: 'status', message: `Mencari ${keyword} di kota: ${city}...` })}\n\n`);

            const searchQuery = encodeURIComponent(`${keyword} di ${city}`);
            await page.goto(`https://www.google.com/maps/search/${searchQuery}?hl=id`, { waitUntil: 'networkidle2' });
            await randomDelay(3000, 5000);

            res.write(`data: ${JSON.stringify({ type: 'status', message: `Melakukan scroll otomatis di ${city}...` })}\n\n`);
            await page.evaluate(async () => {
                const wrapper = document.querySelector('div[role="feed"]');
                if (!wrapper) return;
                await new Promise((resolve) => {
                    let totalHeight = 0;
                    const distance = 400;
                    const timer = setInterval(() => {
                        wrapper.scrollBy(0, distance);
                        totalHeight += distance;
                        if (totalHeight >= wrapper.scrollHeight || totalHeight > 15000) {
                            clearInterval(timer);
                            resolve();
                        }
                    }, 1000);
                });
            });

            await randomDelay(2000, 3000);

            const placeUrls = await page.$$eval('a[href*="/maps/place/"]', els =>
                [...new Set(els.map(el => el.href).filter(h => h.includes('/maps/place/')))]
            );
            res.write(`data: ${JSON.stringify({ type: 'status', message: `Ditemukan ${placeUrls.length} bisnis di ${city}. Mengumpulkan detail...` })}\n\n`);

            for (let i = 0; i < placeUrls.length; i++) {
                try {
                    const detailPage = await browser.newPage();
                    await detailPage.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
                    await detailPage.goto(placeUrls[i], { waitUntil: 'networkidle2', timeout: 20000 });
                    await randomDelay(2500, 4000);

                    await detailPage.evaluate(async () => {
                        const panel = document.querySelector('div[role="main"]') ||
                                      document.querySelector('div.m6QErb') ||
                                      document.querySelector('div.TIHn2');
                        if (panel) {
                            panel.scrollTop = 600;
                            await new Promise(r => setTimeout(r, 1500));
                            panel.scrollTop = 0;
                        }
                    });

                    await detailPage.waitForSelector('a[data-item-id="authority"]', { timeout: 5000 }).catch(() => {});
                    await detailPage.waitForSelector('h1.DUwDvf', { timeout: 8000 }).catch(() => {});

                    const currentUrl = detailPage.url();
                    const coordsMatch = currentUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);

                    const leadData = await detailPage.evaluate(() => {
                        const grab = (sel) => document.querySelector(sel)?.innerText.trim() || '';

                        const websiteEl =
                            document.querySelector('a[data-item-id="authority"]') ||
                            document.querySelector('a[data-tooltip="Buka situs"]') ||
                            document.querySelector('a[aria-label*="Situs Web"]');

                        const phoneBtn =
                            document.querySelector('button[data-item-id^="phone:tel:"]') ||
                            document.querySelector('button[aria-label*="Telepon"]') ||
                            document.querySelector('button[aria-label*="Phone"]');
                        const phone = phoneBtn?.innerText.trim() ||
                            phoneBtn?.getAttribute('aria-label')?.replace(/^(Telepon|Phone):\s*/i, '').trim() || '';

                        const rawWebsite = websiteEl?.href || '';
                        const website = rawWebsite && !rawWebsite.includes('google.') ? rawWebsite : '';

                        return {
                            name: grab('h1.DUwDvf'),
                            rating: grab('span.ce9u8b') || grab('div.F7nice span'),
                            reviews: grab('span[aria-label*="ulasan"]'),
                            address: grab('button[data-item-id="address"]'),
                            phone,
                            website
                        };
                    });

                    await detailPage.close();

                    if (leadData.name) {
                        let finalWebsite = leadData.website;

                        if (!finalWebsite) {
                            res.write(`data: ${JSON.stringify({ type: 'status', message: `🔍 Mencari website ${leadData.name} via Google...` })}\n\n`);
                            finalWebsite = await findWebsiteViaGoogle(browser, leadData.name);
                        }

                        const finalLead = {
                            id: Date.now() + i,
                            companyName: leadData.name,
                            city: city,
                            address: leadData.address || 'Alamat tidak tersedia',
                            latitude: coordsMatch ? coordsMatch[1] : "",
                            longitude: coordsMatch ? coordsMatch[2] : "",
                            phone: leadData.phone || 'Tidak tersedia',
                            website: finalWebsite || 'Tidak memiliki website',
                            rating: leadData.rating || "0",
                            reviews: parseInt(leadData.reviews?.replace(/\D/g, '') || 0),
                            category: keyword
                        };
                        res.write(`data: ${JSON.stringify({ type: 'lead', data: finalLead })}\n\n`);
                        res.write(`data: ${JSON.stringify({ type: 'status', message: `✅ [${i+1}/${placeUrls.length}] ${leadData.name}` })}\n\n`);
                    }
                } catch (e) {
                    console.log("Lewati item karena error:", e.message);
                }
            }
        }

        res.write(`data: ${JSON.stringify({ type: 'done', message: 'Scraping selesai.' })}\n\n`);
    } catch (err) {
        console.error("Scraper Error:", err.message);
        res.write(`data: ${JSON.stringify({ type: 'error', message: err.message })}\n\n`);
    } finally {
        if (browser) await browser.close();
        res.end();
    }
});

const PORT = 3001;
app.listen(PORT, () => {
    console.log(`\n==================================================`);
    console.log(`Backend Scraper NawaTara aktif di: http://localhost:${PORT}`);
    console.log(`==================================================\n`);
});
