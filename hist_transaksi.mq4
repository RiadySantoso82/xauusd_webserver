//+------------------------------------------------------------------+
//|                                               hist_transaksi.mq4 |
//|                                  Copyright 2025, MetaQuotes Ltd. |
//|                                             https://www.mql5.com |
//+------------------------------------------------------------------+
#property copyright "Copyright 2025, MetaQuotes Ltd."
#property link      "https://www.mql5.com"
#property version   "1.00"
#property strict

#include <sqlitelocal.mqh>
//+------------------------------------------------------------------+
//| Expert initialization function                                   |
//+------------------------------------------------------------------+

int Size=0,PrevSize=0;
int TotalCounter;

// database name 
string db = "TradeTrans.db";

// table name
string trans_table = "trans";
string parameter_table = "parameters";
string closed_trans_table = "closed_trans";

int OrdId[],PrevOrdId[];
string OrdSym[],PrevOrdSym[];
int OrdTyp[],PrevOrdTyp[];
double OrdLot[],PrevOrdLot[];
double OrdPrice[],PrevOrdPrice[];
double OrdSL[],PrevOrdSL[];
double OrdTP[],PrevOrdTP[];
datetime OrdDate[],PrevOrdDate[];

int OnInit()
{
   if (!sqlite_init()) {
      return INIT_FAILED;
   }
   
   string path = sqlite_get_fname (db);
   Print ("Dest DB path: " + path);
   
   if (!do_check_table_exists (db, trans_table)) {
        Print ("DB not exists, create schema table " + trans_table);
        do_exec (db, "create table " + trans_table + " (OrdId INTEGER PRIMARY KEY,OrdSym text,OrdTyp INTEGER,OrdLot REAL,OrdPrice REAL,OrdSL REAL,OrdTP REAL, OrdClosed INTEGER,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");        
   }
   
   if (!do_check_table_exists (db, closed_trans_table)) {
        Print ("DB not exists, create schema table " + closed_trans_table);
        do_exec (db, "create table " + closed_trans_table + " (ClosedOrdId INTEGER PRIMARY KEY,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");        
   }
   
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   sqlite_finalize();
}

void OnTick()
{
   get_positions();
   if(compare_positions()) save_positions();
}

void get_positions() {
  Size=OrdersTotal();
  if (Size!= PrevSize) {
    ArrayResize(OrdId,Size);
    ArrayResize(OrdSym,Size);
    ArrayResize(OrdTyp,Size);
    ArrayResize(OrdLot,Size);
    ArrayResize(OrdPrice,Size);
    ArrayResize(OrdSL,Size);
    ArrayResize(OrdTP,Size);
    ArrayResize(OrdDate,Size);
  }

  for(int cnt=0;cnt<Size;cnt++) {
    OrderSelect(cnt, SELECT_BY_POS, MODE_TRADES);
    OrdId[cnt]=OrderTicket();
    OrdSym[cnt]=OrderSymbol();
    OrdTyp[cnt]=OrderType();
    OrdLot[cnt]=OrderLots();
    OrdPrice[cnt]=OrderOpenPrice();
    OrdSL[cnt]=OrderStopLoss();
    OrdTP[cnt]=OrderTakeProfit();
    OrdDate[cnt]=OrderOpenTime();
  }  
} 

bool compare_positions() {
  if (PrevSize != Size)return(true);
  for(int i=0;i<Size;i++) {
    if (PrevOrdSL[i]!=OrdSL[i])return(true);
    if (PrevOrdTP[i]!=OrdTP[i])return(true);
    if (PrevOrdPrice[i]!=OrdPrice[i])return(true);
    if (PrevOrdId[i]!=OrdId[i])return(true);
    if (PrevOrdSym[i]!=OrdSym[i])return(true);
    if (PrevOrdPrice[i]!=OrdPrice[i])return(true);
    if (PrevOrdLot[i]!=OrdLot[i])return(true);
    if (PrevOrdTyp[i]!=OrdTyp[i])return(true);
    if (PrevOrdDate[i]!=OrdDate[i])return(true);
  }    
  return(false);
}

void save_positions() {
  string whereInClosed = "";
  
  if (PrevSize != Size) {
    if (PrevSize > 0) {
       if (PrevSize > Size) {
           whereInClosed = GetDifferenceAsString(PrevOrdId,OrdId);
       }
    }
    ArrayResize(PrevOrdId,Size);
    ArrayResize(PrevOrdSym,Size);
    ArrayResize(PrevOrdTyp,Size);
    ArrayResize(PrevOrdLot,Size);
    ArrayResize(PrevOrdPrice,Size);
    ArrayResize(PrevOrdSL,Size);
    ArrayResize(PrevOrdTP,Size);
    ArrayResize(PrevOrdDate,Size);
    PrevSize=Size;
  }
  
  
  for(int i=0;i<Size;i++) {
    PrevOrdId[i]=OrdId[i];
    PrevOrdSym[i]=OrdSym[i];
    PrevOrdTyp[i]=OrdTyp[i];
    PrevOrdLot[i]=OrdLot[i];
    PrevOrdPrice[i]=OrdPrice[i];
    PrevOrdSL[i]=OrdSL[i];
    PrevOrdTP[i]=OrdTP[i];
    PrevOrdDate[i]=OrdDate[i];
  }

   if (do_check_table_exists (db, trans_table)) {
     TotalCounter++;
     if (Size == 0) {
         do_exec(db,"DELETE FROM " + trans_table);
     }
     if (whereInClosed != "") {
         do_exec(db,"UPDATE " + trans_table + " SET OrdClosed = 1 WHERE OrdId IN (" + whereInClosed + ")");
         do_exec(db,"DELETE FROM " + trans_table + " WHERE created_at < datetime('now', '-2 days');");
     }
     
     for(int i=0;i<Size;i++) {
        do_exec(db, "UPDATE " + trans_table + " SET "
          + "OrdLot=" + OrdLot[i] + ","
          + "OrdSL=" + OrdSL[i] + ","
          + "OrdTP=" + OrdTP[i] + " WHERE OrdId = " + OrdId[i] + ";"
        );
        string created_at_str = "'" + TimeToString(OrdDate[i], TIME_DATE|TIME_MINUTES|TIME_SECONDS) + "'";
        do_exec(db, "insert into " + trans_table + " (OrdId,OrdSym,OrdTyp,OrdLot,OrdPrice,OrdSL,OrdTP,OrdClosed,created_at) SELECT " 
        + OrdId[i]
        + ",'" + OrdSym[i] + "'"
        + "," + OrdTyp[i]
        + "," + OrdLot[i]
        + "," + OrdPrice[i]
        + "," + OrdSL[i]
        + "," + OrdTP[i]
        + ",0"
        + "," + created_at_str
        + " WHERE NOT EXISTS (SELECT 1 FROM " + trans_table +" WHERE OrdId = " + OrdId[i] + ");");
     }
  } else {
      Print("Table " + trans_table + " Not Found");
  }
  
}

string GetDifferenceAsString(int &prevOrdId[], int &ordId[])
{
   string whereIn = "";
   int prevSize = ArraySize(prevOrdId);
   int ordSize  = ArraySize(ordId);
   
   for(int i = 0; i < prevSize; i++)
   {
      bool found = false;
      for(int j = 0; j < ordSize; j++)
      {
         if(prevOrdId[i] == ordId[j])
         {
            found = true;
            break; // sudah ketemu, keluar loop
         }
      }
      if(!found)
      {
         whereIn += IntegerToString(prevOrdId[i]) + ",";
      }
   }
   
   // hapus koma terakhir kalau ada
   int len = StringLen(whereIn);
   if(len > 0 && StringGetChar(whereIn, len - 1) == ',')
      whereIn = StringSubstr(whereIn, 0, len - 1);
   
   return whereIn;
}


bool do_check_table_exists (string pdb, string table)
{
    int res = sqlite_table_exists (pdb, table + "");

    if (res < 0) {
        PrintFormat ("Check for table existence failed with code %d", res);
        return (false);
    }

    return (res > 0);
}

void do_exec (string pdb, string exp)
{
    int res = sqlite_exec (pdb, exp + "");
    
    if (res != 0) {
        PrintFormat ("Expression '%s' failed with code %d", exp, res);
    }
}