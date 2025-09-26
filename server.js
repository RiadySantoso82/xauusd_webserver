import express from 'express';
import cors from 'cors';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { WebSocketServer } from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

// --- Enable CORS untuk frontend (Vite default di 5173) ---
app.use(cors({
    origin: 'http://localhost:5173',
    credentials: true
}));

// --- SQLite ---
const dbPromise = open({
    filename: path.join(__dirname, 'xauusd_ticks.db'),
    driver: sqlite3.Database
});

const dbTransaksi = open({
    filename: path.join("C:\\Users\\riady\\AppData\\Roaming\\MetaQuotes\\Terminal\\2191F4A3D14D7B4B1EBB84F924777883\\MQL4\\Files\\SQLite", 'TradeTrans.db'),
    driver: sqlite3.Database
});

// --- API untuk load OHLC M1 ---
app.get('/api/ohlc', async (req, res) => {
    const db = await dbPromise;
    const cutoff = Math.floor(Date.now() / 1000) - 24 * 60 * 60; // 24 jam terakhir

    const rows = await db.all(`
        SELECT
            (timestamp/60)*60 AS minute,
            MIN(price) AS low,
            MAX(price) AS high,
            (SELECT price FROM ticks t2 
                WHERE (t2.timestamp/60) = (t1.timestamp/60) 
                ORDER BY timestamp ASC LIMIT 1) AS open,
            (SELECT price FROM ticks t2 
                WHERE (t2.timestamp/60) = (t1.timestamp/60) 
                ORDER BY timestamp DESC LIMIT 1) AS close
        FROM ticks t1
        WHERE timestamp >= ?
        GROUP BY minute
        ORDER BY minute
    `, [cutoff]);

    res.json(rows);
});

// --- API untuk load transaksi aktif ---
app.get('/api/trade', async (req, res) => {
    const db = await dbTransaksi;
    const rows = await db.all(`
        SELECT OrdId, OrdSym, OrdTyp, OrdLot, OrdPrice, OrdSL, OrdTP, OrdClosed, created_at 
        FROM trans
        WHERE OrdClosed = 0
        ORDER BY OrdId
    `);
    res.json(rows);
});

// --- Start HTTP server ---
const server = app.listen(PORT, () =>
    console.log(`Backend running at http://localhost:${PORT}`)
);

// --- WebSocket for live updates ---
const wss = new WebSocketServer({ server });

wss.on('connection', () => {
    console.log('[WS] Client connected');
});

let currentCandle = null;
let lastMinute = 0;
let lastTradeId = 0;

// --- Broadcast candlestick terbaru ---
async function broadcastLatestTick() {
    const db = await dbPromise;
    const row = await db.get(
        "SELECT * FROM ticks ORDER BY timestamp DESC LIMIT 1"
    );

    if (!row) return;

    const minute = Math.floor(row.timestamp / 60) * 60;
    const price = parseFloat(row.price);
    const symbol = "XAUUSDm";

    const tickMsg = {
        type: "tick",
        symbol,
        price,
        time: row.timestamp
    };
    wss.clients.forEach(client => {
        if (client.readyState === 1) client.send(JSON.stringify(tickMsg));
    });

    if (minute !== lastMinute) {
        // --- candle lama selesai, kirim ---
        if (currentCandle) {
            const msg = JSON.stringify({ type: "candle", ...currentCandle });
            wss.clients.forEach(client => {
                if (client.readyState === 1) client.send(msg);
            });
        }

        // --- mulai candle baru ---
        currentCandle = {
            time: minute,
            open: price,
            high: price,
            low: price,
            close: price,
        };
        lastMinute = minute;
    } else {
        // --- update candle berjalan ---
        currentCandle.high = Math.max(currentCandle.high, price);
        currentCandle.low = Math.min(currentCandle.low, price);
        currentCandle.close = price;

        // kirim update candle berjalan
        const msg = JSON.stringify({ type: "candle", ...currentCandle });
        wss.clients.forEach(client => {
            if (client.readyState === 1) client.send(msg);
        });
    }
}

// --- Broadcast transaksi terbaru ---
let sentTradeIds = new Set(); // simpan semua trade yang pernah dikirim

async function broadcastLatestTrade() {
    const db = await dbTransaksi;
    const rows = await db.all("SELECT * FROM trans ORDER BY OrdId ASC");

    const currentIds = new Set(rows.map(r => r.OrdId));

    // --- Kirim trade baru / update ---
    rows.forEach(trade => {
        if (!sentTradeIds.has(trade.OrdId)) {
            const tradeMsg = {
                type: "trade",
                id: trade.OrdId,
                symbol: trade.OrdSym,
                side: trade.OrdTyp === 0 ? "BUY" : "SELL",
                lot: trade.OrdLot,
                price: parseFloat(trade.OrdPrice),
                sl: parseFloat(trade.OrdSL),
                tp: parseFloat(trade.OrdTP),
                closed: trade.OrdClosed,
                time: trade.created_at,
            };
            wss.clients.forEach(client => {
                if (client.readyState === 1) client.send(JSON.stringify(tradeMsg));
            });
            sentTradeIds.add(trade.OrdId);
        } else if (trade.OrdClosed === 1) {
            // update trade yang baru saja di-close
            const closedMsg = {
                type: "trade",
                id: trade.OrdId,
                closed: 1
            };
            wss.clients.forEach(client => {
                if (client.readyState === 1) client.send(JSON.stringify(closedMsg));
            });
        }
    });

    // --- Cek trade yang sudah dihapus dari DB (hard delete) ---
    sentTradeIds.forEach(id => {
        if (!currentIds.has(id)) {
            const deleteMsg = {
                type: "trade",
                id,
                deleted: true // frontend akan remove marker & row tabel
            };
            console.log(deleteMsg);
            wss.clients.forEach(client => {
                if (client.readyState === 1) client.send(JSON.stringify(deleteMsg));
            });
            sentTradeIds.delete(id);
        }
    });
}


// --- Interval loop ---
setInterval(broadcastLatestTick, 1000);   // cek candle tiap detik
setInterval(broadcastLatestTrade, 2000); // cek transaksi tiap 2 detik
