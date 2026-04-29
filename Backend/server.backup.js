// backend/server.js
const express = require('express');
const puppeteer = require('puppeteer');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// Helper delay (Human-like behavior)
const randomDelay = async (min = 2000, max = 5000) => {
    const delay = Math.floor(Math.random() * (max - min + 1)) + min;
    return new Promise(resolve => setTimeout(resolve, delay));
};

app.get('/api/scrape', async (req, res) => {
    const { keyword, cities } = req.query;
    
    if (!keyword || !cities) {
        return res.status(400).json({ error: 'Keyword dan kota diperlukan.' });
    }

    const cityList = cities.split(',').map(c => c.trim());

    // Setup SSE Headers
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
            
            // FIX: URL Google Maps yang benar tanpa angka 0 di depan kurung kurawal
            await page.goto(`https://www.google.com/maps/search/${searchQuery}?hl=id`, { waitUntil: 'networkidle2' });
            
            await randomDelay(3000, 5000);

            // PROSES AUTO-SCROLL
            res.write(`data: ${JSON.stringify({ type: 'status', message: `Melakukan scroll otomatis di ${city}...` })}\n\n`);
            await page.evaluate(async () => {
                const wrapper = document.querySelector('div[role="feed"]');
                if (!wrapper) return;
                
                await new Promise((resolve) => {
                    let totalHeight = 0;
                    let distance = 400;
                    let timer = setInterval(() => {
                        let scrollHeight = wrapper.scrollHeight;
                        wrapper.scrollBy(0, distance);
                        totalHeight += distance;

                        if (totalHeight >= scrollHeight || totalHeight > 15000) {
                            clearInterval(timer);
                            resolve();
                        }
                    }, 1000);
                });
            });

            await randomDelay(2000, 3000);

            // Kumpulkan semua URL dari halaman list dulu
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

                    // Scroll halaman detail agar semua elemen ter-render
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

                    // Tunggu elemen website muncul, kalau tidak ada dalam 5 detik lanjut
                    await detailPage.waitForSelector('a[data-item-id="authority"]', { timeout: 5000 }).catch(() => {});
                    await detailPage.waitForSelector('h1.DUwDvf', { timeout: 8000 }).catch(() => {});

                    const currentUrl = detailPage.url();
                    const coordsMatch = currentUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);

                    const leadData = await detailPage.evaluate(() => {
                        const grab = (sel) => document.querySelector(sel)?.innerText.trim() || '';

                        // Fallback selectors untuk website
                        const websiteEl =
                            document.querySelector('a[data-item-id="authority"]') ||
                            document.querySelector('a[href*="http"][data-tooltip="Buka situs web"]') ||
                            document.querySelector('a[href*="http"][aria-label*="situs"]') ||
                            document.querySelector('a[href*="http"][aria-label*="website"]') ||
                            document.querySelector('a[href*="http"][aria-label*="Website"]') ||
                            [...document.querySelectorAll('a[href^="http"]')].find(a =>
                                !a.href.includes('google.com') && !a.href.includes('goo.gl')
                            );

                        // Fallback selectors untuk telepon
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
                        const finalLead = {
                            id: Date.now() + i,
                            companyName: leadData.name,
                            city: city,
                            address: leadData.address || 'Alamat tidak tersedia',
                            latitude: coordsMatch ? coordsMatch[1] : "",
                            longitude: coordsMatch ? coordsMatch[2] : "",
                            phone: leadData.phone || 'Tidak tersedia',
                            website: leadData.website || 'Tidak memiliki website',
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