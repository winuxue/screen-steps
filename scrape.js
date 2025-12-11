const axios = require('axios');
const cheerio = require('cheerio');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const MAIN_URL = 'https://accounttech.screenstepslive.com/m/116834';
const PDF_DIR = path.join(__dirname, 'pdfs');

// Ensure PDF directory exists
if (!fs.existsSync(PDF_DIR)) {
  fs.mkdirSync(PDF_DIR);
}

// Axios instance with headers
const client = axios.create({
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
  }
});

// Function to download a file
async function downloadFile(fileUrl, outputPath) {
  try {
    const writer = fs.createWriteStream(outputPath);

    const response = await client({
      url: fileUrl,
      method: 'GET',
      responseType: 'stream',
    });

    response.data.pipe(writer);

    return new Promise((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
    });
  } catch (error) {
    console.error(`Error downloading file from ${fileUrl}:`, error.message);
    throw error;
  }
}

// Function to sanitize filename
function sanitizeFilename(name) {
  return name.replace(/[^a-z0-9\-_]/gi, '_').toLowerCase();
}

// Extract slug from URL
function getSlugFromUrl(url) {
  const parts = url.split('/');
  return parts[parts.length - 1];
}

async function scrape() {
  try {
    console.log('Fetching main page...');
    const mainResponse = await client.get(MAIN_URL);
    const $ = cheerio.load(mainResponse.data);

    // Set to store unique article links
    const articleLinks = new Set();
    // Set to store chapter links to visit
    const chapterLinks = new Set();

    // 1. Find initial article links on main page
    $('a').each((index, element) => {
      const href = $(element).attr('href');
      if (!href) return;

      const fullUrl = new URL(href, MAIN_URL).href;

      if (href.includes('/a/')) {
        articleLinks.add(fullUrl);
      } else if (href.includes('/c/') && $(element).text().toLowerCase().includes('show all')) {
        // Find "Show all" links which point to chapters
        chapterLinks.add(fullUrl);
      }
    });

    console.log(`Found ${articleLinks.size} articles on main page.`);
    console.log(`Found ${chapterLinks.size} chapters to visit.`);

    // 2. Visit each chapter page to find more articles
    for (const chapterUrl of chapterLinks) {
        console.log(`Visiting chapter: ${chapterUrl}`);
        try {
            const chapterResponse = await client.get(chapterUrl);
            const $chapter = cheerio.load(chapterResponse.data);

            $chapter('a').each((index, element) => {
                const href = $chapter(element).attr('href');
                if (href && href.includes('/a/')) {
                    const fullUrl = new URL(href, chapterUrl).href;
                    articleLinks.add(fullUrl);
                }
            });
            // Small delay
            await new Promise(resolve => setTimeout(resolve, 500));
        } catch (err) {
            console.error(`Error visiting chapter ${chapterUrl}:`, err.message);
        }
    }

    const uniqueArticles = Array.from(articleLinks);
    console.log(`Total unique articles found: ${uniqueArticles.length}`);

    // 3. Iterate through articles
    for (let i = 0; i < uniqueArticles.length; i++) {
      const articleUrl = uniqueArticles[i];
      console.log(`Processing ${i + 1}/${uniqueArticles.length}: ${articleUrl}`);

      // Generate filename early to check existence
      const slug = getSlugFromUrl(articleUrl);
      const filename = `${sanitizeFilename(slug)}.pdf`;
      const filePath = path.join(PDF_DIR, filename);

      if (fs.existsSync(filePath)) {
          console.log(`  PDF already exists: ${filename}, skipping.`);
          continue;
      }

      try {
        const articleResponse = await client.get(articleUrl);
        const $article = cheerio.load(articleResponse.data);

        // Find PDF download link
        let pdfLink = null;
        $article('a').each((idx, el) => {
            const href = $article(el).attr('href');
            if (href && href.includes('/pdfs/') && href.includes('/download')) {
                pdfLink = href;
                return false; // Break the loop
            }
        });

        if (pdfLink) {
            const fullPdfUrl = new URL(pdfLink, articleUrl).href;

            console.log(`  Downloading PDF to: ${filename}`);
            await downloadFile(fullPdfUrl, filePath);
            console.log(`  Download complete.`);
            // Small delay to be polite
            await new Promise(resolve => setTimeout(resolve, 500));

        } else {
            console.log('  No PDF download link found.');
        }

      } catch (err) {
        console.error(`  Error processing article ${articleUrl}:`, err.message);
      }
    }

    console.log('All done!');

  } catch (error) {
    console.error('Main script error:', error);
  }
}

scrape();
