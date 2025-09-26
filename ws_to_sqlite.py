import os
import websocket
import json
import sqlite3
import time
from datetime import datetime, timedelta
from dotenv import load_dotenv
from threading import Thread

# --- Load token ---
load_dotenv()
token = os.getenv("ALLTICK_TOKEN")
if not token:
    raise Exception("Token AllTick tidak ditemukan di environment")

DB_FILE = "xauusd_ticks.db"

# --- SQLite setup ---
conn = sqlite3.connect(DB_FILE, check_same_thread=False)
cursor = conn.cursor()
cursor.execute("""
CREATE TABLE IF NOT EXISTS ticks (
    timestamp INTEGER PRIMARY KEY,
    price REAL
)
""")
conn.commit()

# --- Global WebSocket state ---
ws_conn = None
ws_connected = False
reconnect_delay = 10  # default delay jika terputus (detik)
retention_days = 2    # hapus data > 2 hari

# --- Fungsi hapus data lama ---
def cleanup_old_data():
    global cursor, conn
    while True:
        cutoff = int((datetime.utcnow() - timedelta(days=retention_days)).timestamp())
        cursor.execute("DELETE FROM ticks WHERE timestamp < ?", (cutoff,))
        conn.commit()
        # Debug
        print(f"[CLEANUP] Hapus data sebelum {datetime.utcfromtimestamp(cutoff)}")
        time.sleep(3600)  # cek setiap 1 jam

# --- WebSocket functions ---
def on_message(ws, message):
    global cursor, conn
    data = json.loads(message)
    if 'data' not in data:
        return

    tick = data['data']
    if 'tick_time' not in tick or 'bids' not in tick or 'asks' not in tick:
        return

    ts = int(tick['tick_time']) // 1000
    bid_price = float(tick['bids'][0]['price'])
    ask_price = float(tick['asks'][0]['price'])
    price = (bid_price + ask_price) / 2

    # Debug log
    print(f"[TICK] {datetime.utcfromtimestamp(ts)} - price={price}")

    # Simpan ke SQLite
    cursor.execute("INSERT OR REPLACE INTO ticks (timestamp, price) VALUES (?,?)", (ts, price))
    conn.commit()

def on_error(ws, error):
    print(f"[ERROR] {error}")

def on_close(ws, code, msg):
    global ws_connected, ws_conn
    ws_connected = False
    ws_conn = None
    print(f"[CLOSED] Code={code}, Msg={msg}")

def on_open(ws):
    global ws_connected
    ws_connected = True
    print("[CONNECTED] WebSocket connected")
    subscribe_message = {
        "cmd_id": 22002,
        "seq_id": 123,
        "trace": "unique_trace_id",
        "data": {
            "symbol_list": [
                { "code": "XAUUSD", "depth_level": 0 }
            ]
        }
    }
    ws.send(json.dumps(subscribe_message))

# --- Safe WebSocket start ---
def start_ws(delay=reconnect_delay):
    global ws_conn, ws_connected
    url = f"wss://quote.alltick.io/quote-b-ws-api?token={token}"

    while True:
        if ws_conn and ws_connected:
            print(f"[INFO] WebSocket sudah aktif, menggunakan koneksi yang ada")
            time.sleep(delay)
            continue

        try:
            ws_conn = websocket.WebSocketApp(
                url,
                on_message=on_message,
                on_error=on_error,
                on_close=on_close
            )
            ws_conn.on_open = on_open
            ws_conn.run_forever()
        except Exception as e:
            print(f"[ERROR] {e}")

        print(f"[INFO] Koneksi putus, reconnect setelah {delay} detik...")
        time.sleep(delay)

if __name__ == "__main__":
    # Jalankan thread cleanup data lama
    Thread(target=cleanup_old_data, daemon=True).start()
    
    # Bisa ubah delay di sini jika mau
    reconnect_delay = 3
    start_ws(reconnect_delay)
