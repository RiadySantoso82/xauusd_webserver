import { createChart, CrosshairMode, CandlestickSeries, LineStyle } from 'lightweight-charts';

// --- Chart setup ---
const chartContainer = document.getElementById('chart');
const chart = createChart(chartContainer, {
    width: window.innerWidth,
    height: window.innerHeight * 0.6,
    layout: { background: { type: 'solid', color: 'white' }, textColor: 'black', fontSize: 12 },
    grid: { vertLines: { color: '#222' }, horzLines: { color: '#222' } },
    crosshair: { mode: CrosshairMode.Normal },
    rightPriceScale: { borderColor: '#555', visible: true, drawTicks: true, scaleMargins: { top: 0.1, bottom: 0.1 } },
    leftPriceScale: { visible: false },
    timeScale: { borderColor: '#555', visible: true, timeVisible: true, secondsVisible: false, fixLeftEdge: true }
});

const candleSeries = chart.addSeries(CandlestickSeries, {
    upColor: '#26a69a',
    downColor: '#ef5350',
    borderUpColor: '#26a69a',
    borderDownColor: '#ef5350',
    wickUpColor: '#26a69a',
    wickDownColor: '#ef5350',
});

// --- Storage ---
let tradePriceLines = {};
let latestPriceData = {};
const contractSizes = { 'EURUSD': 100000, 'USDJPY': 100000, 'XAUUSDm': 100 };
const defaultSymbol = 'XAUUSDm';
const spreadValues = { 'EURUSD': 0.00016, 'USDJPY': 0.016, 'XAUUSDm': 0.16 }; // contoh spread

// --- Table & P/L ---
const totalPlContainer = document.createElement('div');
totalPlContainer.style.margin = '10px 0';
totalPlContainer.style.fontWeight = 'bold';
document.body.appendChild(totalPlContainer);

const tableWrapper = document.createElement('div');
tableWrapper.style.overflowX = 'auto';
tableWrapper.style.marginTop = '20px';
document.body.appendChild(tableWrapper);

const tableContainer = document.createElement('table');
tableContainer.id = 'tradeTable';
tableContainer.style.width = '100%';
tableContainer.style.borderCollapse = 'collapse';
tableContainer.innerHTML = `
<thead>
<tr>
<th>Trade ID</th>
<th>Symbol</th>
<th>Side</th>
<th>Lot</th>
<th>Price</th>
<th>SL</th>
<th>TP</th>
<th>Status</th>
<th>Time</th>
</tr>
</thead>
<tbody></tbody>
`;
tableWrapper.appendChild(tableContainer);
const tradeTableBody = tableContainer.querySelector('tbody');

// --- Render trade row ---
function renderTradeRow(trade) {
    const tr = document.createElement('tr');
    tr.id = `trade-${trade.OrdId}`;
    tr.innerHTML = `
<td>${trade.OrdId}</td>
<td>${trade.OrdSym}</td>
<td>${trade.OrdTyp === 0 ? 'BUY' : 'SELL'}</td>
<td>${trade.OrdLot}</td>
<td>${trade.OrdPrice}</td>
<td>${trade.OrdSL || ''}</td>
<td>${trade.OrdTP || ''}</td>
<td>${trade.OrdClosed === 0 ? 'OPEN' : 'CLOSED'}</td>
<td>${trade.created_at}</td>
`;
    return tr;
}

// --- Update total P/L ---
function updateTotalPL() {
    let totalPL = 0;
    for (const tradeId in tradePriceLines) {
        const trade = tradePriceLines[tradeId].tradeData;
        const symbol = trade.OrdSym;
        const lot = parseFloat(trade.OrdLot);
        const side = trade.OrdTyp === 0 ? 'BUY' : 'SELL';
        const lastPrice = latestPriceData[symbol];
        if (!lastPrice) continue;

        const contractSize = contractSizes[symbol] || 1;
        const spread = spreadValues[symbol] || 0;
        let entryPrice = parseFloat(trade.OrdPrice);

        // Apply spread
        if (side === 'BUY') entryPrice += spread;
        else entryPrice -= spread;

        let pl = 0;
        // JPY pair
        if (symbol.endsWith('JPY')) {
            pl = side === 'BUY'
                ? (lastPrice - entryPrice) * lot * contractSize / lastPrice
                : (entryPrice - lastPrice) * lot * contractSize / lastPrice;
        } else {
            // Forex / XAUUSD
            pl = side === 'BUY'
                ? (lastPrice - entryPrice) * lot * contractSize
                : (entryPrice - lastPrice) * lot * contractSize;
        }

        pl = Math.round(pl * 100) / 100;
        totalPL += pl;
    }

    totalPlContainer.innerText = `Total Profit/Loss: ${totalPL.toFixed(2)} USD`;
}

// --- Resize chart ---
function resizeChart() {
    chart.applyOptions({ width: window.innerWidth, height: window.innerHeight * 0.6 });
}
let resizeTimeout;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(resizeChart, 200);
});
resizeChart();

// --- Timezone dropdown ---
let timezone = "local";
const select = document.createElement("select");
select.innerHTML = `
<option value="local">Local (UTC+7)</option>
<option value="UTC">UTC</option>
`;
select.style.position = "absolute";
select.style.top = "10px";
select.style.right = "10px";
document.body.appendChild(select);
select.addEventListener("change", e => {
    timezone = e.target.value;
    chart.timeScale().applyOptions({});
});

// --- Load OHLC ---
fetch('http://localhost:3000/api/ohlc')
    .then(res => res.json())
    .then(data => {
        const formatted = data.map(d => ({
            time: Number(d.minute),
            open: parseFloat(d.open),
            high: parseFloat(d.high),
            low: parseFloat(d.low),
            close: parseFloat(d.close),
        }));
        candleSeries.setData(formatted);
        chart.timeScale().fitContent();
        if (formatted.length) latestPriceData[defaultSymbol] = formatted[formatted.length - 1].close;
    });

// --- Load active trades ---
fetch('http://localhost:3000/api/trade')
    .then(res => res.json())
    .then(rows => {
        rows.forEach(trade => {
            const tradeId = trade.OrdId;
            const priceLine = candleSeries.createPriceLine({
                price: parseFloat(trade.OrdPrice),
                color: trade.OrdTyp === 0 ? 'green' : 'red',
                lineWidth: 1,
                lineStyle: LineStyle.Dotted,
                axisLabelVisible: true,
                title: `${trade.OrdTyp === 0 ? 'BUY' : 'SELL'} @${trade.OrdPrice} (${trade.OrdLot})`
            });
            priceLine.tradeData = trade;
            tradePriceLines[tradeId] = priceLine;
            tradeTableBody.appendChild(renderTradeRow(trade));
        });
        updateTotalPL();
    });

// --- WebSocket updates ---
const ws = new WebSocket('ws://localhost:3000');
ws.onopen = () => console.log('[WS] Connected');
ws.onmessage = evt => {
    try {
        const data = JSON.parse(evt.data);
        if (data.type === "candle") {
            candleSeries.update({
                time: Number(data.time),
                open: data.open,
                high: data.high,
                low: data.low,
                close: data.close,
            });
            latestPriceData[data.symbol] = data.close;
            updateTotalPL();
        } else if (data.type === "trade") {
            const tradeId = data.id;
            if (data.closed === 0) {
                const priceLine = candleSeries.createPriceLine({
                    price: parseFloat(data.price),
                    color: data.side === "BUY" ? 'green' : 'red',
                    lineWidth: 1,
                    lineStyle: LineStyle.Dotted,
                    axisLabelVisible: true,
                    title: `${data.side} @${data.price} (${data.lot})`
                });
                priceLine.tradeData = {
                    OrdId: tradeId,
                    OrdSym: data.symbol,
                    OrdLot: data.lot,
                    OrdPrice: data.price,
                    OrdTyp: data.side === 'BUY' ? 0 : 1,
                    OrdClosed: data.closed,
                    created_at: data.time
                };
                tradePriceLines[tradeId] = priceLine;

                if (!document.querySelector(`#trade-${tradeId}`)) {
                    tradeTableBody.appendChild(renderTradeRow(priceLine.tradeData));
                }
            } else if (data.deleted) {
                // hapus dari chart
                console.log('data di delete : ', data);
                if (tradePriceLines[data.id]) {
                    candleSeries.removePriceLine(tradePriceLines[data.id]); 
                    delete tradePriceLines[data.id];
                }
                // hapus dari tabel
                const row = document.querySelector(`#trade-${data.id}`);
                if (row) row.remove();
            } else if (data.closed === 1) {
                if (tradePriceLines[tradeId]) {
                    tradePriceLines[tradeId].remove();
                    delete tradePriceLines[tradeId];
                }
                const row = document.querySelector(`#trade-${tradeId}`);
                if (row) row.remove();
            }
            updateTotalPL();
        } else if (data.type === "tick") {
            latestPriceData[data.symbol] = data.price;
            updateTotalPL();
        }
    } catch (e) {
        console.error('[WS] Bad data:', evt.data, e);
    }
};
