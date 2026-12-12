import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { BookOpen, Search, Headphones, FileText, Video, Briefcase } from "lucide-react";
import { supabase } from "../supabase";
import { useAuth } from "../../group-a/contexts/AuthContext";
import { FavouriteToggle } from "../../group-c/components/user/FavouriteToggle";
import { listFavouriteIds, setFavourite } from "../../group-c/services/favourites.service";

export default function Catalogue() {
  const { user } = useAuth();
  
  // 🛡️ BULLETPROOF FRONTEND ISOLATION
  const activeOrgId = localStorage.getItem("active-organisation-id") || (user as any)?.organisation_id; 

  const [materials, setMaterials] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [favouriteIds, setFavouriteIds] = useState<Set<string>>(new Set());
  const [categoryNames, setCategoryNames] = useState<Record<string, string>>({});
  const [categoryFilter, setCategoryFilter] = useState<string>("all");

  useEffect(() => {
    let cancelled = false;
    supabase.from('categories').select('id,name').then(({ data }) => {
      if (!cancelled && data) setCategoryNames(Object.fromEntries(data.map((c: { id: string; name: string }) => [String(c.id), c.name])));
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const fetchMaterials = async () => {
      setIsLoading(true);
      
      let query = supabase.from('materials').select('*').neq('status', 'archived');
      
      // 🛡️ BULLETPROOF FRONTEND ISOLATION
      if (user && activeOrgId) {
        query = query.eq('organisation_id', activeOrgId);
      }

      const { data } = user
        ? await query.order('created_at', { ascending: false })
        : await supabase.from('public_materials').select('*').order('created_at', { ascending: false });
        
      if (data) setMaterials(data);
      setIsLoading(false);
    };
    
    if (user === undefined) return; 
    fetchMaterials();
  }, [user, activeOrgId]);

  useEffect(() => {
    if (!user) { setFavouriteIds(new Set()); return; }
    let cancelled = false;
    listFavouriteIds().then((ids) => { if (!cancelled) setFavouriteIds(new Set(ids)); }).catch((error) => { console.warn("Could not load favourites", error); });
    return () => { cancelled = true; };
  }, [user]);

  const toggleFavourite = async (materialId: string) => {
    const wasFavourite = favouriteIds.has(materialId);
    setFavouriteIds((current) => { const next = new Set(current); wasFavourite ? next.delete(materialId) : next.add(materialId); return next; });
    try {
      await setFavourite(materialId, !wasFavourite);
    } catch (error) {
      setFavouriteIds((current) => { const next = new Set(current); wasFavourite ? next.add(materialId) : next.delete(materialId); return next; });
      console.warn("Could not update favourite", error);
    }
  };

  const needle = searchQuery.trim().toLowerCase();
  const matchesSearch = (m: any) =>
    !needle ||
    [m.title, m.author, m.description, m.isbn, m.category_name, categoryNames[String(m.category_id)]].some(
      (v) => typeof v === "string" && v.toLowerCase().includes(needle)
    );
    
  const filtered = materials.filter((m) => matchesSearch(m) && (categoryFilter === "all" || String(m.category_id ?? "") === categoryFilter));

  const usedCategoryIds = Array.from(new Set(materials.map((m) => m.category_id).filter(Boolean).map(String)));

  const officeKind = (fileType?: string | null, fileUrl?: string | null): 'docx' | 'pptx' | null => {
    const t = `${fileType ?? ''} ${fileUrl ?? ''}`.toLowerCase();
    if (t.includes('wordprocessingml') || t.includes('msword') || t.includes('docx')) return 'docx';
    if (t.includes('presentationml') || t.includes('powerpoint') || t.includes('pptx')) return 'pptx';
    return null;
  };
  const officeMaterials = filtered.filter((m) => officeKind(m.file_type, m.file_url) !== null);
  const suggestions = needle ? materials.filter(matchesSearch).slice(0, 5) : [];

  return (
    <div className="flex flex-col min-h-screen bg-[#F8FAFC]">
      {/* HERO SECTION */}
      <section className="relative bg-[#062B2E] text-white px-12 py-12 overflow-hidden">
        <div className="relative z-10 max-w-2xl">
          <p className="text-[11px] font-bold tracking-[0.2em] text-[#A8D9DC] uppercase mb-2">Your Next Discovery Starts Here</p>
          <h1 className="text-[48px] leading-tight font-serif mb-3">Browse your library</h1>
          <p className="text-[16px] text-white/70 mb-6 max-w-lg">Big ideas, new perspectives, and the resources to take you further.</p>
          
          {/* Hero Search */}
          <div className="relative w-full max-w-lg">
            <div className="flex items-center bg-white rounded-md p-1 shadow-lg">
              <Search className="h-5 w-5 text-gray-400 ml-3" />
              <input 
                type="text" 
                placeholder="Search by title, author, category or ISBN..." 
                className="flex-1 px-3 py-2 text-[#062B2E] outline-none text-sm bg-transparent" 
                value={searchQuery} 
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setShowSuggestions(true);
                }} 
                onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
              />
              <button className="bg-[#0A3D42] text-white px-6 py-2 rounded text-sm font-medium hover:bg-[#12686E] transition">Search</button>
            </div>
            {/* Hero Suggestions Dropdown */}
            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-2 bg-white rounded-md shadow-xl border border-gray-100 overflow-hidden z-50">
                {suggestions.map((mat) => (
                  <button
                    key={mat.id}
                    onClick={() => {
                      setSearchQuery(mat.title);
                      setShowSuggestions(false);
                    }}
                    className="w-full text-left px-4 py-3 text-sm text-[#0F172A] hover:bg-gray-50 transition border-b border-gray-50 last:border-0 flex items-center gap-2"
                  >
                    <Search size={14} className="text-gray-400" />
                    <span className="font-medium">{mat.title}</span>
                    <span className="text-gray-400 text-xs ml-auto">{mat.author}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          
          <p className="mt-4 text-[13px] text-white/40">
            Popular: Novel <span className="mx-1">•</span> Science <span className="mx-1">•</span> Design <span className="mx-1">•</span> Personal growth
          </p>
        </div>
        
        <div className="absolute right-0 bottom-0 h-full w-1/2 bg-[url('https://images.unsplash.com/photo-1544947950-fa07a98d237f?q=80&w=1000&auto=format&fit=crop')] bg-cover bg-center opacity-60 mix-blend-luminosity" style={{ maskImage: 'linear-gradient(to right, transparent, black)' }}></div>
        <div className="absolute bottom-0 left-0 right-0 h-16 bg-gradient-to-t from-[#062B2E] to-transparent"></div>
      </section>

      {/* MAIN FEED */}
      <main className="max-w-[1200px] mx-auto px-8 py-10 w-full flex-1 space-y-12">
        
        {/* Filters */}
        {usedCategoryIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by category">
            {["all", ...usedCategoryIds].map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setCategoryFilter(id)}
                aria-pressed={categoryFilter === id}
                className={`rounded-full border px-4 py-1.5 text-sm transition ${categoryFilter === id ? "border-[#0A3D42] bg-[#0A3D42] text-white" : "border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-gray-50"}`}
              >
                {id === "all" ? "All categories" : categoryNames[id] ?? "Other"}
              </button>
            ))}
          </div>
        )}

        {/* SECTION 1: BOOKS */}
        <section>
          <div className="flex items-center justify-between mb-6 border-b border-[#E2E8F0] pb-4">
            <div>
              <h2 className="text-[28px] font-serif text-[#0F172A]">Books & E-books</h2>
              <p className="text-[#64748B] mt-1 text-[14px]">Read text-based materials like PDFs and EPUBs.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {isLoading ? <p className="text-[#64748B] col-span-3">Loading...</p> : 
              filtered.filter(m => m.file_type?.includes('pdf') || m.file_type?.includes('epub')).map((mat) => (
                <Link to={`/material/${mat.id}`} key={mat.id} className="group border border-[#E2E8F0] bg-white rounded-lg overflow-hidden hover:shadow-md transition flex flex-col">
                  <div className="h-48 bg-[#F1F5F9] relative overflow-hidden">
                    {mat.image_url ? <img src={mat.image_url} className="w-full h-full object-cover" /> : <div className="flex h-full items-center justify-center"><BookOpen size={40}/></div>}
                    {user && <FavouriteToggle active={favouriteIds.has(String(mat.id))} materialTitle={mat.title} onToggle={() => void toggleFavourite(String(mat.id))} />}
                    <div className="absolute top-3 left-3 bg-white/90 backdrop-blur px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                      {mat.file_type?.includes('epub') ? <><BookOpen size={14} className="text-[#0B7A63]"/> EPUB</> : <><FileText size={14} className="text-red-500"/> PDF</>}
                    </div>
                  </div>
                  <div className="p-5 flex flex-col flex-1">
                    <h3 className="text-[20px] font-serif text-[#0F172A] leading-tight mb-1">{mat.title}</h3>
                    <p className="text-[14px] text-[#64748B] mb-4">{mat.author}</p>
                  </div>
                </Link>
              ))
            }
          </div>
        </section>

        {/* SECTION 2: DOCUMENTS & PRESENTATIONS */}
        <section>
          <div className="flex items-center justify-between mb-6 border-b border-[#E2E8F0] pb-4">
            <div>
              <h2 className="text-[28px] font-serif text-[#0F172A]">Documents & Presentations</h2>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {isLoading ? <p className="text-[#64748B] col-span-3">Loading...</p> : officeMaterials.length === 0 ? (
              <p className="text-[#64748B] col-span-3">No documents or presentations yet.</p>
            ) : (
              officeMaterials.map((mat) => (
                <Link to={`/material/${mat.id}`} key={mat.id} className="group border border-[#E2E8F0] bg-white rounded-lg overflow-hidden hover:shadow-md transition flex flex-col no-underline text-inherit">
                  <div className="h-48 bg-[#F1F5F9] relative overflow-hidden">
                    {mat.image_url ? <img src={mat.image_url} alt="" className="w-full h-full object-cover" /> : <div className="flex h-full items-center justify-center text-[#64748B]"><Briefcase size={40}/></div>}
                    <div className="absolute top-3 left-3 bg-white/90 backdrop-blur px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                      {officeKind(mat.file_type, mat.file_url) === 'docx' ? (
                        <><FileText size={14} className="text-blue-600"/> DOCX</>
                      ) : (
                        <><Briefcase size={14} className="text-orange-500"/> PPTX</>
                      )}
                    </div>
                  </div>
                  <div className="p-5 flex flex-col flex-1">
                    <h3 className="text-[20px] font-serif text-[#0F172A] leading-tight mb-1">{mat.title}</h3>
                    <p className="text-[14px] text-[#64748B] mb-4">{mat.author}</p>
                  </div>
                </Link>
              ))
            )}
          </div>
        </section>

        {/* SECTION 3: AUDIO */}
        <section>
          <div className="flex items-center justify-between mb-6 border-b border-[#E2E8F0] pb-4">
            <div>
              <h2 className="text-[28px] font-serif text-[#0F172A]">Audio Library</h2>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtered.filter(m => m.file_type?.includes('audio')).length === 0 ? (
              <p className="text-[#64748B] col-span-3">No audio materials yet.</p>
            ) : (
              filtered.filter(m => m.file_type?.includes('audio')).map((mat) => (
                <Link to={`/material/${mat.id}`} key={mat.id} className="group border border-[#E2E8F0] bg-white rounded-lg p-4 flex gap-4 hover:shadow-md transition items-center">
                   <div className="h-20 w-20 bg-[#F1F5F9] rounded-md overflow-hidden shrink-0 relative">
                      {mat.image_url ? <img src={mat.image_url} className="w-full h-full object-cover"/> : <div className="flex h-full items-center justify-center"><Headphones size={24}/></div>}
                      {user && <FavouriteToggle active={favouriteIds.has(String(mat.id))} materialTitle={mat.title} compact onToggle={() => void toggleFavourite(String(mat.id))} />}
                   </div>
                   <div className="flex-1">
                     <span className="text-[10px] font-bold text-purple-600 bg-purple-50 px-2 py-0.5 rounded">AUDIO</span>
                     <h3 className="text-[16px] font-semibold text-[#0F172A] mt-1 leading-tight">{mat.title}</h3>
                     <p className="text-[13px] text-[#64748B]">{mat.author}</p>
                   </div>
                </Link>
              ))
            )}
          </div>
        </section>

        {/* SECTION 4: VIDEOS */}
        <section>
          <div className="flex items-center justify-between mb-6 border-b border-[#E2E8F0] pb-4">
            <div>
              <h2 className="text-[28px] font-serif text-[#0F172A]">Video Library</h2>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtered.filter(m => m.file_type?.includes('video')).length === 0 ? (
              <p className="text-[#64748B] col-span-3">No video materials yet.</p>
            ) : (
              filtered.filter(m => m.file_type?.includes('video')).map((mat) => (
                <Link to={`/material/${mat.id}`} key={mat.id} className="group border border-[#E2E8F0] bg-white rounded-lg overflow-hidden hover:shadow-md transition flex flex-col">
                  <div className="h-48 bg-[#F1F5F9] relative overflow-hidden">
                    {mat.image_url ? <img src={mat.image_url} className="w-full h-full object-cover" /> : <div className="flex h-full items-center justify-center"><Video size={40}/></div>}
                    {user && <FavouriteToggle active={favouriteIds.has(String(mat.id))} materialTitle={mat.title} onToggle={() => void toggleFavourite(String(mat.id))} />}
                  </div>
                  <div className="p-5">
                    <h3 className="text-[20px] font-serif text-[#0F172A] leading-tight mb-1">{mat.title}</h3>
                    <p className="text-[14px] text-[#64748B]">{mat.author}</p>
                  </div>
                </Link>
              ))
            )}
          </div>
        </section>

        {/* SECTION 5: IMAGES */}
        <section>
          <div className="flex items-center justify-between mb-6 border-b border-[#E2E8F0] pb-4">
            <div>
              <h2 className="text-[28px] font-serif text-[#0F172A]">Visual Archives</h2>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtered.filter(m => m.file_type?.includes('image')).length === 0 ? (
              <p className="text-[#64748B] col-span-3">No image materials yet.</p>
            ) : (
              filtered.filter(m => m.file_type?.includes('image')).map((mat) => (
                <Link to={`/material/${mat.id}`} key={mat.id} className="group border border-[#E2E8F0] bg-white rounded-lg overflow-hidden hover:shadow-md transition flex flex-col">
                  <div className="h-48 bg-[#F1F5F9] relative overflow-hidden">
                    {mat.image_url ? (
                      <img src={mat.image_url} className="w-full h-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center"><FileText size={40}/></div>
                    )}
                    {user && <FavouriteToggle active={favouriteIds.has(String(mat.id))} materialTitle={mat.title} onToggle={() => void toggleFavourite(String(mat.id))} />}
                    <div className="absolute top-3 left-3 bg-white/90 backdrop-blur px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider">
                      IMAGE
                    </div>
                  </div>
                  <div className="p-5">
                    <h3 className="text-[20px] font-serif text-[#0F172A] leading-tight mb-1">{mat.title}</h3>
                    <p className="text-[14px] text-[#64748B]">{mat.author}</p>
                  </div>
                </Link>
              ))
            )}
          </div>
        </section>

      </main>
    </div>
  );
}