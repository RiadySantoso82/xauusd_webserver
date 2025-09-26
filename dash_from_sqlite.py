import sqlite3
import pandas as pd
from datetime import datetime, timedelta
from dash import Dash, dcc, html
from dash.dependencies import Output, Input
import plotly.graph_objs as go

# --- Setup Dash ---
app = Dash(__name__)
app.layout = html.Div([
    html.H2("XAU/USD M1 Candlestick Chart (TradingView Style)"),
    dcc.Graph(id='live-chart'),
    dcc.Interval(id='interval-component', interval=5000, n_intervals=0)
])

DB_FILE = "xauusd_ticks.db"
BUFFER_HOURS = 24

@app.callback(
    Output('live-chart', 'figure'),
    Input('interval-component', 'n_intervals')
)
def update_chart(n):
    conn = sqlite3.connect(DB_FILE)
    df = pd.read_sql_query("SELECT * FROM ticks", conn)
    conn.close()

    if df.empty:
        return go.Figure()

    cutoff = int((datetime.utcnow() - timedelta(hours=BUFFER_HOURS)).timestamp())
    df = df[df['timestamp'] >= cutoff]

    # --- Agregasi M1 ---
    df['minute'] = df['timestamp'] // 60 * 60
    ohlc = df.groupby('minute').agg(
        open=('price','first'),
        high=('price','max'),
        low=('price','min'),
        close=('price','last')
    ).reset_index()

    ohlc['datetime'] = pd.to_datetime(ohlc['minute'], unit='s')

    # --- Candlestick mirip TradingView ---
    fig = go.Figure(data=[go.Candlestick(
        x=ohlc['datetime'],
        open=ohlc['open'],
        high=ohlc['high'],
        low=ohlc['low'],
        close=ohlc['close'],
        increasing_line_color='lime',
        decreasing_line_color='red',
        increasing_fillcolor='rgba(0,255,0,0.3)',
        decreasing_fillcolor='rgba(255,0,0,0.3)',
        hoverinfo='x+open+high+low+close'
    )])

    # --- Layout ala TradingView ---
    fig.update_layout(
        xaxis_rangeslider_visible=False,
        xaxis=dict(showgrid=True, gridcolor='gray'),
        yaxis=dict(showgrid=True, gridcolor='gray'),
        template='plotly_dark',
        margin=dict(l=10, r=10, t=30, b=10),
        plot_bgcolor='black',
        paper_bgcolor='black'
    )

    return fig

if __name__ == "__main__":
    app.run(debug=False)
