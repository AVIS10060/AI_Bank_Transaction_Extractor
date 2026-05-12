import React, { useState, useCallback, useMemo } from 'react';
import { useDropzone } from 'react-dropzone';
import { GoogleGenAI, Type, Schema } from '@google/genai';
import { ArrowUpRight, Search, Download, UploadCloud, RefreshCw, FileText, CheckCircle2, AlertTriangle, ShieldCheck, CheckCircle } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import Papa from 'papaparse';

// We do NOT use the server routes for extraction if we already have the API key on the client.
// To save server load on Vercel/Cloud Run, we can use the genai SDK right here in the client since AI Studio exposes GEMINI_API_KEY.
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

type Transaction = {
  id: string;
  date: string; // YYYY-MM-DD
  description: string;
  amount: number;
  category: string;
  notes: string;
  confidence: number;
};

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [insight, setInsight] = useState<string>("Upload a statement to generate insights.");
  const [search, setSearch] = useState("");
  const [ocrQuality, setOcrQuality] = useState<string>("Unknown");

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    const uploadedFile = acceptedFiles[0];
    if (!uploadedFile) return;
    
    setFile(uploadedFile);
    setIsProcessing(true);
    setProgressText("Uploading & preparing file...");
    setTransactions([]);
    setInsight("");

    try {
      // FileReader to get base64
      const reader = new FileReader();
      reader.readAsDataURL(uploadedFile);
      reader.onload = async () => {
        try {
          const base64Data = (reader.result as string).split(',')[1];
          setProgressText("Analyzing statement with Gemini AI...");
          
          const schema: Schema = {
              type: Type.OBJECT,
              properties: {
                  transactions: {
                      type: Type.ARRAY,
                      items: {
                          type: Type.OBJECT,
                          properties: {
                              date: { type: Type.STRING, description: "Format YYYY-MM-DD" },
                              description: { type: Type.STRING },
                              amount: { type: Type.NUMBER, description: "Negative for debit/expense, positive for credit/income" },
                              category: { type: Type.STRING, description: "One of: Food, Shopping, Fuel, Rent, Salary, Transfer, EMI, Utilities, Entertainment, Travel, Medical, ATM, Investment, Unknown" },
                              notes: { type: Type.STRING },
                              confidence: { type: Type.NUMBER, description: "0.0 to 1.0 confidence score of the extracted data" },
                          },
                          required: ["date", "description", "amount", "category", "confidence"],
                      }
                  },
                  insight: { type: Type.STRING, description: "A highly useful 1-2 sentence insight about spending patterns found in this statement. Look for subscriptions or anomalies." },
                  ocrQuality: { type: Type.STRING, description: "High, Medium, or Low based on text legibility." },
              },
              required: ["transactions", "insight", "ocrQuality"]
          };

          const response = await ai.models.generateContent({
            model: "gemini-2.5-pro",
            contents: [
              {
                role: "user",
                parts: [
                  { inlineData: { mimeType: uploadedFile.type, data: base64Data } },
                  { text: "Extract ALL transactions from this bank statement. Ignore headers, footers, and page numbers. Ensure the dates are YYYY-MM-DD. Calculate amounts as negative (-) if it's money leaving the account (debit/expense) and positive (+) if it is money entering the account (credit/salary). Categorize appropriately." }
                ]
              }
            ],
            config: {
              responseMimeType: "application/json",
              responseSchema: schema,
              temperature: 0.1,
            }
          });

          const resText = response.text || "{}";
          const data = JSON.parse(resText);
          
          if (data.transactions) {
            setTransactions(data.transactions.map((t: any) => ({...t, id: Math.random().toString(36).substr(2, 9)})));
          }
          if (data.insight) setInsight(data.insight);
          if (data.ocrQuality) setOcrQuality(data.ocrQuality);
          
          setProgressText("");
          setIsProcessing(false);
          
        } catch (e: any) {
          console.error(e);
          setIsProcessing(false);
          setInsight("Error processing the document. Please ensure it is a valid bank statement.");
        }
      };
    } catch (error) {
      console.error(error);
      setIsProcessing(false);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'application/pdf': ['.pdf'],
      'image/png': ['.png'],
      'image/jpeg': ['.jpg', '.jpeg'],
    },
    maxFiles: 1,
    multiple: false
  } as any);

  const exportCSV = () => {
    const csv = Papa.unparse(transactions.map(t => ({
      Date: t.date,
      Description: t.description,
      Amount: t.amount,
      Category: t.category,
      Notes: t.notes || "",
    })));
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `transactions_export_${format(new Date(), 'yyyy-MM-dd')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filteredTransactions = useMemo(() => {
    if (!search) return transactions;
    return transactions.filter(t => 
      t.description.toLowerCase().includes(search.toLowerCase()) ||
      t.category.toLowerCase().includes(search.toLowerCase()) ||
      t.date.includes(search)
    );
  }, [transactions, search]);

  const stats = useMemo(() => {
    let income = 0;
    let expenses = 0;
    const categoryTotals: Record<string, number> = {};

    transactions.forEach(t => {
      if (t.amount > 0) income += t.amount;
      else expenses += Math.abs(t.amount);

      if (t.amount < 0) {
        categoryTotals[t.category] = (categoryTotals[t.category] || 0) + Math.abs(t.amount);
      }
    });

    const topCategories = Object.entries(categoryTotals)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);

    const avgConfidence = transactions.length 
      ? (transactions.reduce((acc, t) => acc + (t.confidence || 1.0), 0) / transactions.length) * 100
      : 0;

    return { income, expenses, topCategories, avgConfidence };
  }, [transactions]);

  const getCategoryColor = (category: string) => {
    const map: Record<string, string> = {
      'Food': 'bg-indigo-400/10 text-indigo-400 border-indigo-400/20',
      'Shopping': 'bg-amber-400/10 text-amber-400 border-amber-400/20',
      'Salary': 'bg-emerald-400/10 text-emerald-400 border-emerald-400/20',
      'Transfer': 'bg-emerald-400/10 text-emerald-400 border-emerald-400/20',
      'Travel': 'bg-sky-400/10 text-sky-400 border-sky-400/20',
      'ATM': 'bg-rose-400/10 text-rose-400 border-rose-400/20',
      'Utilities': 'bg-slate-400/10 text-slate-400 border-slate-400/20',
    };
    return map[category] || 'bg-slate-500/10 text-slate-400 border-slate-500/20';
  };

  const getCategoryDot = (category: string) => {
    const map: Record<string, string> = {
      'Food': 'bg-indigo-400',
      'Shopping': 'bg-amber-400',
      'Salary': 'bg-emerald-400',
      'Travel': 'bg-sky-400',
      'ATM': 'bg-rose-400',
      'Utilities': 'bg-slate-400',
    };
    return map[category] || 'bg-slate-400';
  };

  return (
    <div className="w-full h-screen bg-slate-950 text-slate-200 font-sans flex flex-col overflow-hidden relative">
      {/* Background Mesh Orbs */}
      <div className="absolute top-[-100px] left-[-100px] w-[400px] h-[400px] bg-indigo-600/20 rounded-full blur-[120px]"></div>
      <div className="absolute bottom-[-100px] right-[-100px] w-[500px] h-[500px] bg-emerald-600/10 rounded-full blur-[120px]"></div>

      {/* Navigation Bar */}
      <nav className="h-16 border-b border-white/10 flex items-center justify-between px-8 backdrop-blur-md bg-white/5 z-10 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-gradient-to-br from-indigo-500 to-emerald-400 rounded-lg flex items-center justify-center font-bold text-white shadow-lg">S</div>
          <span className="text-xl font-semibold tracking-tight">Sensei <span className="text-indigo-400">OCR</span></span>
        </div>
        <div className="flex items-center gap-6">
          <div className="flex gap-4 text-sm font-medium text-slate-400">
            <a href="#" className="text-white">Dashboard</a>
            <a href="#" className="hover:text-white transition-colors">History</a>
          </div>
          <div className="w-8 h-8 rounded-full bg-slate-800 border border-white/10 flex items-center justify-center overflow-hidden">
            <div className="w-full h-full bg-indigo-500/20"></div>
          </div>
        </div>
      </nav>

      {/* Main Content Layout */}
      <main className="flex-1 flex flex-col md:flex-row p-6 gap-6 z-10 min-h-0">
        
        {/* Sidebar / Analytics Pane */}
        <section className="w-full md:w-72 flex flex-col gap-6 shrink-0 overflow-y-auto hidden-scrollbar pb-6">
          
          {/* Upload Area */}
          <div {...getRootProps()} className={`p-5 rounded-2xl border-2 border-dashed backdrop-blur-xl transition-colors cursor-pointer text-center flex flex-col items-center justify-center gap-2
              ${isDragActive ? 'border-indigo-400 bg-indigo-500/10' : 'border-white/20 bg-white/5 hover:border-indigo-400/50 hover:bg-white/10'}
            `}>
            <input {...getInputProps()} />
            {isProcessing ? (
              <>
                <RefreshCw className="w-8 h-8 text-indigo-400 animate-spin" />
                <p className="text-sm font-medium text-slate-300">{progressText}</p>
              </>
            ) : (
              <>
                <UploadCloud className="w-8 h-8 text-indigo-400" />
                <p className="text-sm font-medium text-slate-300">Drag & Drop Statement</p>
                <p className="text-xs text-slate-500">PDF, JPG, PNG up to 50MB</p>
              </>
            )}
          </div>

           {/* Stat Cards - Only show if transactions exist */}
          {transactions.length > 0 && (
            <>
              <div className="p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xl group hover:bg-white/10 transition-colors">
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">Extraction Confidence</p>
                <div className="flex items-baseline gap-2">
                  <span className={`text-3xl font-bold ${stats.avgConfidence > 90 ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {stats.avgConfidence.toFixed(1)}%
                  </span>
                </div>
                <div className="mt-3 w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
                  <div 
                    className={`h-full ${stats.avgConfidence > 90 ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]' : 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.5)]'}`} 
                    style={{width: `${stats.avgConfidence}%`}}
                  ></div>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xl">
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-4">Top Spending Categories</p>
                <div className="space-y-3">
                  {stats.topCategories.length > 0 ? stats.topCategories.map(([cat, amount]) => (
                    <div key={cat} className="flex justify-between items-center text-sm">
                      <span className="flex items-center gap-2">
                        <div className={`w-2 h-2 rounded-full ${getCategoryDot(cat)}`}></div> 
                        {cat}
                      </span>
                      <span className="font-medium">${amount.toFixed(2)}</span>
                    </div>
                  )) : (
                    <div className="text-xs text-slate-500">No expenses recorded</div>
                  )}
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-indigo-500/10 border border-indigo-500/20">
                <h4 className="text-sm font-semibold text-indigo-300 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4" /> AI Insight
                </h4>
                <p className="text-xs leading-relaxed text-indigo-100/80 mt-2">
                  {insight}
                </p>
              </div>
            </>
          )}

          {transactions.length === 0 && !isProcessing && (
             <div className="flex-1 flex items-center justify-center text-slate-500 text-sm text-center px-4">
               Upload a bank statement PDF or image to see extraction preview and analytics.
             </div>
          )}

        </section>

        {/* Main Data Area */}
        <section className="flex-1 flex flex-col bg-white/5 rounded-3xl border border-white/10 backdrop-blur-xl overflow-hidden shadow-2xl shadow-black/40 min-h-[500px]">
          
          {/* Table Header/Toolbar */}
          <div className="px-6 py-5 border-b border-white/10 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/[0.02]">
            <div>
              <h2 className="text-lg font-bold flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-400" />
                {file ? file.name : 'Waiting for file...'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {transactions.length} transactions {file && `• OCR Quality: ${ocrQuality}`}
              </p>
            </div>
            
            <div className="flex items-center gap-3 w-full sm:w-auto">
              {transactions.length > 0 && (
                <>
                  <div className="relative flex-1 sm:flex-none">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input 
                      type="text" 
                      placeholder="Search..." 
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="bg-white/5 border border-white/10 rounded-full pl-9 pr-4 py-1.5 text-xs w-full sm:w-48 focus:outline-none focus:border-indigo-500/50 transition-colors"
                    />
                  </div>
                  <button 
                    onClick={exportCSV}
                    className="flex items-center gap-1.5 px-4 py-1.5 bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-xs font-bold rounded-full hover:bg-emerald-500/30 transition-colors shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Table Content */}
          <div className="flex-1 overflow-auto">
            <table className="w-full text-left border-collapse min-w-[700px]">
              <thead className="bg-white/[0.03] text-[10px] uppercase tracking-widest text-slate-500 font-bold border-b border-white/5 sticky top-0 z-10 backdrop-blur-md">
                <tr>
                  <th className="px-6 py-3 whitespace-nowrap">Date</th>
                  <th className="px-6 py-3">Description</th>
                  <th className="px-6 py-3 whitespace-nowrap">Amount</th>
                  <th className="px-6 py-3 whitespace-nowrap">Category</th>
                  <th className="px-6 py-3">Notes</th>
                </tr>
              </thead>
              <tbody className="text-sm divide-y divide-white/5">
                {isProcessing && (
                   <tr>
                     <td colSpan={5} className="px-6 py-20 text-center text-slate-400">
                       <RefreshCw className="w-6 h-6 text-indigo-400 animate-spin mx-auto mb-3" />
                       <p className="text-sm font-medium">Extracting structured data from document...</p>
                       <p className="text-xs text-slate-500 mt-1">This usually takes 5-15 seconds.</p>
                     </td>
                   </tr>
                )}
                {!isProcessing && transactions.length === 0 && (
                   <tr>
                     <td colSpan={5} className="px-6 py-20 text-center text-slate-500">
                        <UploadCloud className="w-8 h-8 opacity-20 mx-auto mb-3" />
                        No transactions extracted yet. Upload a statement to begin.
                     </td>
                   </tr>
                )}
                {!isProcessing && filteredTransactions.map((tx, i) => (
                  <tr key={tx.id} className={`hover:bg-white/[0.03] transition-colors ${i % 2 === 0 ? '' : 'bg-white/[0.01]'}`}>
                    <td className="px-6 py-4 text-slate-400 whitespace-nowrap text-xs">{tx.date}</td>
                    <td className="px-6 py-4 font-medium max-w-[200px] truncate" title={tx.description}>{tx.description}</td>
                    <td className={`px-6 py-4 whitespace-nowrap font-medium ${tx.amount < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                      {tx.amount > 0 ? '+' : ''}{tx.amount < 0 ? '-' : ''}${Math.abs(tx.amount).toFixed(2)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase tracking-wider ${getCategoryColor(tx.category)}`}>
                        {tx.category}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-xs text-slate-500 pr-6 flex items-center justify-between group">
                      <span className="truncate max-w-[150px]" title={tx.notes}>{tx.notes}</span>
                      {tx.confidence < 0.8 && (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-500 opacity-50 ml-2 shrink-0 group-hover:opacity-100 transition-opacity" title={`Low Confidence: ${(tx.confidence * 100).toFixed(0)}%`} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination (Simplified visual) */}
          {transactions.length > 0 && (
            <div className="px-6 py-4 border-t border-white/5 flex items-center justify-between text-xs text-slate-500 bg-white/[0.02] shrink-0">
              <span>Showing {filteredTransactions.length} of {transactions.length} transactions</span>
            </div>
          )}
        </section>
      </main>

      {/* Footer Status */}
      <footer className="h-8 px-6 bg-slate-900 border-t border-white/5 flex items-center justify-between text-[10px] text-slate-500 shrink-0">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5"><div className="w-1.5 h-1.5 rounded-full bg-emerald-500"></div> System Online</span>
          <span>Gemini 2.5 Pro Ready</span>
        </div>
        <div className="flex items-center gap-4">
          <span>v2.5.0-stable</span>
          <span className="hidden sm:inline">Secure Processing</span>
        </div>
      </footer>
    </div>
  );
}

