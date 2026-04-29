import React, { useState, useRef, useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { 
  Building2, MapPin, Search, Phone, CheckCircle, Clock, 
  Database, FileSpreadsheet, ExternalLink, Layers
} from 'lucide-react';

// Fix icon marker default leaflet agar muncul dengan benar
import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';
let DefaultIcon = L.icon({
    iconUrl: icon,
    shadowUrl: iconShadow,
    iconSize: [25, 41],
    iconAnchor: [12, 41]
});
L.Marker.prototype.options.icon = DefaultIcon;

// Komponen untuk otomatis menggerakkan peta saat ada data baru
function ChangeView({ center, zoom }) {
    const map = useMap();
    useEffect(() => {
        if (center[0] && center[1]) {
            map.setView(center, zoom);
        }
    }, [center, zoom, map]);
    return null;
}

function App() {
  // --- STATE MANAGEMENT ---
  const [keyword, setKeyword] = useState('');
  const [cities, setCities] = useState('');
  const [leads, setLeads] = useState([]);
  const [logs, setLogs] = useState([{ time: new Date().toLocaleTimeString(), message: 'Siap untuk memulai pencarian.' }]);
  const [isLoading, setIsLoading] = useState(false);
  const [mapCenter, setMapCenter] = useState([-6.1754, 106.8272]); // Default ke Jakarta
  const [mapZoom, setMapZoom] = useState(11);
  const eventSourceRef = useRef(null);

  // --- LOGIC: MEMULAI SCRAPING ---
  const startScraping = () => {
    if (!keyword || !cities) return alert("Mohon isi Parameter Ekstraksi terlebih dahulu.");
    
    setIsLoading(true);
    setLeads([]); // Reset data lama saat mulai pencarian baru
    setLogs([{ time: new Date().toLocaleTimeString(), message: 'Menghubungkan ke server scraper NawaTara...' }]);
    
    const backendUrl = `http://localhost:3001/api/scrape?keyword=${encodeURIComponent(keyword)}&cities=${encodeURIComponent(cities)}`;

    // Membuka koneksi real-time (SSE)
    eventSourceRef.current = new EventSource(backendUrl);

    eventSourceRef.current.onmessage = (event) => {
        const payload = JSON.parse(event.data);
        const currentTime = new Date().toLocaleTimeString();

        if (payload.type === 'status') {
            setLogs(prev => [...prev, { time: currentTime, message: payload.message }].slice(-50));
        } else if (payload.type === 'lead') {
            const newLead = payload.data;
            setLeads(prevLeads => {
                const isDuplicate = prevLeads.some(l => l.companyName === newLead.companyName);
                if (isDuplicate) return prevLeads;
                return [...prevLeads, newLead].sort((a, b) => b.reviews - a.reviews);
            });
            if (newLead.latitude && newLead.longitude) {
                setMapCenter([parseFloat(newLead.latitude), parseFloat(newLead.longitude)]);
                setMapZoom(14);
            }
        } else if (payload.type === 'done') {
            setLogs(prev => [...prev, { time: currentTime, message: '✅ Scraping selesai!' }]);
            stopScraping();
        } else if (payload.type === 'error') {
            setLogs(prev => [...prev, { time: currentTime, message: `❌ Error: ${payload.message}` }]);
            stopScraping();
        }
    };

    eventSourceRef.current.onerror = () => {
        if (eventSourceRef.current && eventSourceRef.current.readyState !== EventSource.CLOSED) {
            setLogs(prev => [...prev, { time: new Date().toLocaleTimeString(), message: '❌ Koneksi ke backend terputus.' }]);
        }
        stopScraping();
    };
  };

  const stopScraping = () => {
    if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
    }
    setIsLoading(false);
  };

  // --- LOGIC: EXPORT CSV ---
  const exportToCSV = () => {
    if (leads.length === 0) return alert("Tidak ada data untuk di-export.");
    const headers = "Nama Bisnis,Industri,Kota,Alamat,Telepon,Website,Latitude,Longitude,Rating,Total Ulasan";
    const rows = leads.map(l => (
      `"${l.companyName}","${l.industry || keyword}","${l.city}","${l.address}","${l.phone}","${l.website}",${l.latitude},${l.longitude},${l.rating},${l.reviews}`
    )).join("\n");

    const blob = new Blob([`${headers}\n${rows}`], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `MarketAI_Leads_${keyword}.csv`;
    link.click();
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] font-sans text-slate-900">
      {/* HEADER */}
      <header className="bg-[#1e293b] text-white py-4 px-8 flex items-center justify-between shadow-lg sticky top-0 z-[1001]">
        <div className="flex items-center gap-4">
          <div className="bg-blue-600 p-2 rounded-lg shadow-inner">
            <Layers className="w-7 h-7 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-extrabold tracking-tight">Market AI Tools</h1>
              <span className="bg-indigo-500 text-[10px] uppercase px-2 py-0.5 rounded-full font-bold">B2B Edition</span>
            </div>
            <p className="text-[11px] text-slate-400">
              by NawaTara Web Apps • <span className="underline">nawatara.com/market-ai-tools</span>
            </p>
          </div>
        </div>
        <button 
          onClick={exportToCSV}
          className="flex items-center gap-2 bg-[#10b981] hover:bg-[#059669] px-5 py-2.5 rounded-lg text-sm font-bold transition-all shadow-md active:scale-95"
        >
          <FileSpreadsheet className="w-4 h-4" /> Export ke CSV
        </button>
      </header>

      {/* MAIN CONTENT */}
      <main className="p-8 grid grid-cols-12 gap-8">
        
        {/* SIDEBAR LEFT */}
        <div className="col-span-12 lg:col-span-4 flex flex-col gap-6">
          <section className="bg-white p-7 rounded-2xl shadow-sm border border-slate-200">
            <h3 className="text-slate-800 font-bold text-lg mb-6 flex items-center gap-2">
              <Search className="w-5 h-5 text-blue-600" /> Parameter Ekstraksi
            </h3>
            <div className="space-y-5">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-2">Kata Kunci Bisnis / Target Niche</label>
                <input 
                  type="text" value={keyword} onChange={e => setKeyword(e.target.value)}
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-2">Daftar Kota / Wilayah</label>
                <textarea 
                  value={cities} onChange={e => setCities(e.target.value)}
                  rows="3" className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all resize-none"
                />
                <p className="text-[10px] text-slate-400 mt-2 italic">Gunakan koma (,) sebagai pemisah nama kota.</p>
              </div>
              <button 
                onClick={startScraping} disabled={isLoading}
                className={`w-full py-4 rounded-xl font-bold flex justify-center items-center gap-3 transition-all transform shadow-lg 
                ${isLoading ? 'bg-slate-300 text-slate-500 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700 text-white active:scale-95 shadow-blue-100'}`}
              >
                {isLoading ? <Clock className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5" />}
                {isLoading ? 'Sedang Mengekstrak...' : 'Mulai Scraper'}
              </button>
            </div>
          </section>

          {/* LOG TERMINAL */}
          <section className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 flex-grow flex flex-col">
            <h3 className="text-slate-400 font-bold text-[10px] uppercase mb-4 tracking-widest">Live Status Terminal</h3>
            <div className="bg-[#0f172a] p-4 rounded-xl text-[11px] font-mono text-slate-300 h-96 overflow-y-auto space-y-2 border-l-4 border-blue-500 shadow-inner">
                {logs.map((log, i) => (
                    <div key={i} className="flex gap-2 border-b border-slate-800 pb-1 last:border-0">
                        <span className="text-slate-500 italic">{log.time}</span>
                        <span className={log.message.includes('✅') ? 'text-emerald-400' : log.message.includes('❌') ? 'text-rose-400' : ''}>
                          {log.message}
                        </span>
                    </div>
                ))}
            </div>
          </section>
        </div>

        {/* RIGHT AREA: MAP & TABLE */}
        <div className="col-span-12 lg:col-span-8 flex flex-col gap-8">
          {/* MAP */}
          <div className="bg-white p-2 rounded-2xl shadow-sm border border-slate-200 h-[400px] relative z-0 overflow-hidden text-black">
             <MapContainer center={mapCenter} zoom={mapZoom} className="w-full h-full rounded-xl">
                <TileLayer
  url="https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}"
  subdomains={['mt0', 'mt1', 'mt2', 'mt3']}
  attribution='&copy; Google Maps'
/>
                <ChangeView center={mapCenter} zoom={mapZoom} />
                {leads.filter(l => l.latitude && l.longitude).map(lead => (
                    <Marker key={lead.id} position={[lead.latitude, lead.longitude]} icon={DefaultIcon}>
                        <Popup>
                          <div className="p-1">
                            <b className="text-blue-700 block mb-1">{lead.companyName}</b>
                            <p className="text-[10px] m-0 text-slate-600">{lead.address}</p>
                            <p className="text-[10px] m-0 font-bold mt-1 text-slate-800">{lead.rating} ⭐ ({lead.reviews} ulasan)</p>
                          </div>
                        </Popup>
                    </Marker>
                ))}
                {leads.length === 0 && (
                  <div className="absolute inset-0 bg-slate-900/5 z-[1000] flex items-center justify-center backdrop-blur-[1px] pointer-events-none">
                    <p className="bg-white px-6 py-2 rounded-full shadow-xl text-slate-600 font-bold text-xs border border-slate-100">
                       Peta akan otomatis aktif saat data ditarik
                    </p>
                  </div>
                )}
            </MapContainer>
          </div>

          {/* TABLE */}
          <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200">
            <h3 className="text-slate-800 font-extrabold text-lg mb-8 flex items-center gap-3">
              <Building2 className="w-6 h-6 text-blue-600" /> Hasil Scrape ({leads.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-separate border-spacing-y-3">
                <thead>
                  <tr className="text-slate-400 text-[10px] font-bold uppercase tracking-widest">
                    <th className="px-4">Bisnis</th>
                    <th className="px-4">Reputasi</th>
                    <th className="px-4">Kontak</th>
                    <th className="px-4 text-center">Lokasi</th>
                  </tr>
                </thead>
                <tbody>
                  {leads.map(lead => (
                    <tr 
                      key={lead.id} 
                      className="group bg-slate-50/50 hover:bg-blue-50 transition-all"
                    >
                      <td className="py-4 px-4 rounded-l-xl">
                        <p className="font-bold text-slate-800 text-sm">{lead.companyName}</p>
                        <p className="text-[10px] text-slate-400 truncate w-48">{lead.address}</p>
                      </td>
                      <td className="py-4 px-4">
                        <div className="font-bold text-sm flex items-center gap-1">
                          <span className="text-yellow-400">★</span> {lead.rating}
                        </div>
                        <p className="text-[10px] text-slate-400">{lead.reviews} ulasan</p>
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-1.5 mb-1">
                          <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                          {lead.phone && lead.phone !== 'Tidak tersedia' ? (
                            <a href={`tel:${lead.phone}`} className="text-xs font-medium text-slate-700 hover:text-blue-600 transition-colors">{lead.phone}</a>
                          ) : (
                            <span className="text-xs text-slate-400 italic">Tidak tersedia</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                          {lead.website && lead.website !== 'Tidak tersedia' && lead.website !== 'Tidak memiliki website' ? (
                            <a href={lead.website} target="_blank" rel="noreferrer" className="text-xs text-blue-600 font-medium hover:underline truncate max-w-[140px]">
                              {lead.website.replace(/^https?:\/\/(www\.)?/, '')}
                            </a>
                          ) : (
                            <span className="text-xs text-slate-400 italic">Tidak memiliki website</span>
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-4 rounded-r-xl">
                        {(() => {
                          const kotaMatch = lead.address?.match(/Kota ([\w\s]+?)(?:,|$)/) ||
                                           lead.address?.match(/Kabupaten ([\w\s]+?)(?:,|$)/);
                          const wilayah = kotaMatch ? kotaMatch[1].trim() : lead.city;
                          return (
                            <button
                              onClick={() => {
                                if (lead.latitude && lead.longitude) {
                                  setMapCenter([parseFloat(lead.latitude), parseFloat(lead.longitude)]);
                                  setMapZoom(16);
                                }
                              }}
                              className="flex flex-col text-left group/loc w-full"
                            >
                              <span className="flex items-center gap-1 mb-0.5">
                                <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0 group-hover/loc:text-blue-600 transition-colors" />
                                <span className="text-xs font-bold text-slate-700 group-hover/loc:text-blue-600 transition-colors">{wilayah}</span>
                              </span>
                              <span className="text-[10px] text-slate-400 leading-tight line-clamp-2 pl-5">
                                {lead.address && lead.address !== 'Alamat tidak tersedia' ? lead.address : 'Alamat tidak tersedia'}
                              </span>
                            </button>
                          );
                        })()}
                      </td>
                    </tr>
                  ))}
                  {leads.length === 0 && (
                    <tr>
                      <td colSpan="4" className="py-20 text-center text-slate-400">
                        <Database className="w-12 h-12 mx-auto mb-4 opacity-20" />
                        <p className="text-sm font-medium">Belum ada data bisnis.</p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;