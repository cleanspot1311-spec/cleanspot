'use client';

import { useState, useEffect } from 'react';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

export default function CleanSpotApp() {
  const [tab, setTab] = useState<'citizen' | 'ngo'>('citizen');
  const [reports, setReports] = useState<any[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    fetchReports();
  }, []);

  async function fetchReports() {
    const { data } = await supabase
      .from('reports')
      .select('*')
      .order('created_at', { ascending: false });
    if (data) setReports(data);
  }

  function getGPS() {
    setStatusMsg('Fetching GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setStatusMsg('GPS locked!');
      },
      () => {
        // Fallback coordinates (Pimpri-Chinchwad / campus area) if indoors
        setCoords({ lat: 18.6298, lng: 73.7997 });
        setStatusMsg('Using fallback campus coordinates.');
      }
    );
  }

  function fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve((reader.result as string).split(',')[1]);
      reader.onerror = reject;
    });
  }

  async function verifyWithGemini(base64: string, mimeType: string) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.NEXT_PUBLIC_GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { inline_data: { mime_type: mimeType, data: base64 } },
                {
                  text: 'Analyze this image for a waste reporting app. Reply ONLY in JSON: {"isWaste": boolean, "wasteType": "Plastic" | "Organic" | "Construction" | "E-Waste" | "Mixed", "summary": "1 short sentence"}',
                },
              ],
            },
          ],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      }
    );
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    return JSON.parse(text);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !coords) return alert('Please add a photo and GPS location first.');

    setLoading(true);
    setStatusMsg('1/3 Verifying waste with Gemini AI...');

    try {
      const base64 = await fileToBase64(file);
      const aiResult = await verifyWithGemini(base64, file.type);

      if (!aiResult.isWaste) {
        alert(`Rejected by AI: ${aiResult.summary || 'No waste detected in photo.'}`);
        setLoading(false);
        setStatusMsg('');
        return;
      }

      setStatusMsg('2/3 Uploading photo...');
      const fileName = `${Date.now()}-${file.name.replace(/\s+/g, '_')}`;
      const { error: uploadErr } = await supabase.storage
        .from('waste-photos')
        .upload(fileName, file);
      if (uploadErr) throw uploadErr;

      const { data: urlData } = supabase.storage
        .from('waste-photos')
        .getPublicUrl(fileName);

      setStatusMsg('3/3 Dispatching to nearest NGO & awarding points...');
      await supabase.from('reports').insert({
        photo_url: urlData.publicUrl,
        lat: coords.lat,
        lng: coords.lng,
        waste_type: aiResult.wasteType || 'Mixed',
        ai_summary: aiResult.summary || 'Verified waste report',
        status: 'NGO Notified',
        points_awarded: 10,
      });

      setFile(null);
      setPreview('');
      setStatusMsg('Verified! +10 Points added & NGO alerted.');
      fetchReports();
    } catch (err: any) {
      alert('Error: ' + err.message);
      setStatusMsg('');
    } finally {
      setLoading(false);
    }
  }

  async function markCleaned(id: string) {
    await supabase
      .from('reports')
      .update({ status: 'Cleaned', points_awarded: 35 })
      .eq('id', id);
    fetchReports();
  }

  const totalPoints = reports.reduce((sum, r) => sum + (r.points_awarded || 0), 0);

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 p-4 max-w-xl mx-auto">
      {/* Header */}
      <header className="bg-emerald-900 text-white p-4 rounded-2xl shadow mb-4 flex justify-between items-center">
        <div>
          <h1 className="text-xl font-bold">CleanSpot</h1>
          <p className="text-xs text-emerald-200">Report waste. Earn points. Get it cleaned.</p>
        </div>
        <div className="bg-emerald-800 px-3 py-1.5 rounded-xl text-right">
          <div className="text-xs text-emerald-200">Your Wallet</div>
          <div className="text-lg font-bold text-amber-300">{totalPoints} pts</div>
        </div>
      </header>

      {/* Role Switcher Tabs */}
      <div className="grid grid-cols-2 gap-2 mb-4 bg-slate-200 p-1 rounded-xl">
        <button
          onClick={() => setTab('citizen')}
          className={`py-2 rounded-lg font-semibold text-sm ${
            tab === 'citizen' ? 'bg-white shadow text-emerald-900' : 'text-slate-600'
          }`}
        >
          Citizen Reporter
        </button>
        <button
          onClick={() => setTab('ngo')}
          className={`py-2 rounded-lg font-semibold text-sm ${
            tab === 'ngo' ? 'bg-white shadow text-emerald-900' : 'text-slate-600'
          }`}
        >
          NGO Partner ({reports.filter((r) => r.status !== 'Cleaned').length} Open)
        </button>
      </div>

      {/* CITIZEN VIEW */}
      {tab === 'citizen' && (
        <form onSubmit={handleSubmit} className="bg-white p-4 rounded-2xl shadow space-y-4">
          <div>
            <label className="block text-sm font-semibold mb-1">1. Snap or Upload Waste Photo</label>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                setFile(f);
                if (f) setPreview(URL.createObjectURL(f));
              }}
              className="w-full text-sm border rounded-lg p-2"
            />
            {preview && (
              <img src={preview} alt="Preview" className="mt-2 h-44 w-full object-cover rounded-xl" />
            )}
          </div>

          <div>
            <label className="block text-sm font-semibold mb-1">2. Pin GPS Location</label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={getGPS}
                className="bg-slate-800 text-white px-3 py-2 rounded-lg text-sm font-medium"
              >
                Capture GPS
              </button>
              <button
                type="button"
                onClick={() => setCoords({ lat: 18.6298, lng: 73.7997 })}
                className="bg-slate-200 text-slate-800 px-3 py-2 rounded-lg text-sm"
              >
                Use Demo Pin
              </button>
            </div>
            {coords && (
              <p className="text-xs text-emerald-700 mt-1">
                Pinned: {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 rounded-xl disabled:opacity-50"
          >
            {loading ? 'Processing...' : 'Submit Report (+10 Pts)'}
          </button>

          {statusMsg && (
            <p className="text-center text-sm font-medium text-emerald-800 bg-emerald-50 p-2 rounded-lg">
              {statusMsg}
            </p>
          )}
        </form>
      )}

      {/* NGO & LIVE TRACKER VIEW */}
      <div className="mt-6 space-y-3">
        <h2 className="font-bold text-sm uppercase tracking-wider text-slate-500">
          {tab === 'citizen' ? 'Your Live Report Status' : 'Incoming NGO Dispatch Feed'}
        </h2>
        {reports.map((r) => (
          <div key={r.id} className="bg-white p-3 rounded-2xl shadow flex gap-3 items-center">
            <img src={r.photo_url} alt="Waste" className="w-20 h-20 rounded-xl object-cover shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  {r.waste_type}
                </span>
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                    r.status === 'Cleaned'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-blue-100 text-blue-800'
                  }`}
                >
                  {r.status}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1 truncate">{r.ai_summary}</p>
              <a
                href={`https://www.google.com/maps?q=${r.lat},${r.lng}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-blue-600 underline block mt-1"
              >
                Open Google Maps Pin ↗
              </a>
              {tab === 'ngo' && r.status !== 'Cleaned' && (
                <button
                  onClick={() => markCleaned(r.id)}
                  className="mt-2 bg-emerald-600 text-white text-xs font-bold px-3 py-1.5 rounded-lg"
                >
                  Mark Cleaned (+25 Bonus Pts)
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}