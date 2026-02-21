/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { GoogleGenAI, Type } from "@google/genai";
import { 
  Upload, 
  Sparkles, 
  Camera, 
  RefreshCw, 
  ChevronRight, 
  Info,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Edit3,
  Send
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

// Utility for tailwind classes
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Types
interface Outfit {
  id: string;
  type: 'Casual' | 'Business' | 'Night Out';
  name: string;
  description: string;
  imagePrompt: string;
  imageUrl?: string;
  isGeneratingImage: boolean;
}

interface Analysis {
  itemName: string;
  colorPalette: string[];
  styleDescription: string;
  outfits: Outfit[];
}

export default function App() {
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refiningId, setRefiningId] = useState<string | null>(null);
  const [refinePrompt, setRefinePrompt] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setUploadedImage(reader.result as string);
        setAnalysis(null);
        setError(null);
      };
      reader.readAsDataURL(file);
    }
  };

  const analyzeItem = async () => {
    if (!uploadedImage) return;

    setIsAnalyzing(true);
    setError(null);

    try {
      const base64Data = uploadedImage.split(',')[1];
      
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: [
          {
            parts: [
              {
                inlineData: {
                  mimeType: "image/jpeg",
                  data: base64Data,
                },
              },
              {
                text: `Analyze this clothing item and suggest 3 complete outfits: Casual, Business, and Night Out. 
                For each outfit, provide:
                1. A catchy name.
                2. A detailed description of the full outfit (including shoes, accessories, and other clothing pieces that complement this item).
                3. A specific prompt for an image generator to create a high-quality "flat-lay" style image of this outfit. The prompt should explicitly mention including the original item from the photo.
                
                Return the result as a JSON object with the following structure:
                {
                  "itemName": "string",
                  "colorPalette": ["string"],
                  "styleDescription": "string",
                  "outfits": [
                    {
                      "type": "Casual" | "Business" | "Night Out",
                      "name": "string",
                      "description": "string",
                      "imagePrompt": "string"
                    }
                  ]
                }`
              }
            ]
          }
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              itemName: { type: Type.STRING },
              colorPalette: { type: Type.ARRAY, items: { type: Type.STRING } },
              styleDescription: { type: Type.STRING },
              outfits: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING },
                    name: { type: Type.STRING },
                    description: { type: Type.STRING },
                    imagePrompt: { type: Type.STRING }
                  },
                  required: ["type", "name", "description", "imagePrompt"]
                }
              }
            },
            required: ["itemName", "colorPalette", "styleDescription", "outfits"]
          }
        }
      });

      const result = JSON.parse(response.text || '{}');
      
      const outfitsWithIds = result.outfits.map((o: any) => ({
        ...o,
        id: Math.random().toString(36).substr(2, 9),
        isGeneratingImage: true
      }));

      setAnalysis({
        ...result,
        outfits: outfitsWithIds
      });

      // Start generating images for each outfit
      outfitsWithIds.forEach((outfit: Outfit) => {
        generateOutfitImage(outfit.id, outfit.imagePrompt, base64Data);
      });

    } catch (err) {
      console.error(err);
      setError("Failed to analyze the item. Please try again.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const generateOutfitImage = async (outfitId: string, prompt: string, originalItemBase64: string) => {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: {
          parts: [
            {
              inlineData: {
                data: originalItemBase64,
                mimeType: "image/jpeg",
              },
            },
            {
              text: `Create a professional high-fashion flat-lay outfit image. 
              The outfit must center around the clothing item provided in the image.
              Style: ${prompt}. 
              Composition: Clean, organized flat-lay on a neutral background. High quality, soft lighting, professional photography.`
            }
          ]
        },
        config: {
          imageConfig: {
            aspectRatio: "1:1"
          }
        }
      });

      let imageUrl = '';
      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData) {
          imageUrl = `data:image/png;base64,${part.inlineData.data}`;
          break;
        }
      }

      setAnalysis(prev => {
        if (!prev) return null;
        return {
          ...prev,
          outfits: prev.outfits.map(o => 
            o.id === outfitId ? { ...o, imageUrl, isGeneratingImage: false } : o
          )
        };
      });

    } catch (err) {
      console.error(err);
      setAnalysis(prev => {
        if (!prev) return null;
        return {
          ...prev,
          outfits: prev.outfits.map(o => 
            o.id === outfitId ? { ...o, isGeneratingImage: false } : o
          )
        };
      });
    }
  };

  const refineOutfit = async (outfitId: string) => {
    if (!refinePrompt.trim()) return;

    const outfit = analysis?.outfits.find(o => o.id === outfitId);
    if (!outfit || !outfit.imageUrl) return;

    setAnalysis(prev => {
      if (!prev) return null;
      return {
        ...prev,
        outfits: prev.outfits.map(o => 
          o.id === outfitId ? { ...o, isGeneratingImage: true } : o
        )
      };
    });

    const currentImageUrl = outfit.imageUrl.split(',')[1];

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: {
          parts: [
            {
              inlineData: {
                data: currentImageUrl,
                mimeType: "image/png",
              },
            },
            {
              text: `Modify this outfit flat-lay image based on this request: ${refinePrompt}. 
              Keep the overall composition and the main clothing item consistent.`
            }
          ]
        }
      });

      let newImageUrl = '';
      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData) {
          newImageUrl = `data:image/png;base64,${part.inlineData.data}`;
          break;
        }
      }

      setAnalysis(prev => {
        if (!prev) return null;
        return {
          ...prev,
          outfits: prev.outfits.map(o => 
            o.id === outfitId ? { ...o, imageUrl: newImageUrl || o.imageUrl, isGeneratingImage: false } : o
          )
        };
      });
      setRefinePrompt('');
      setRefiningId(null);

    } catch (err) {
      console.error(err);
      setAnalysis(prev => {
        if (!prev) return null;
        return {
          ...prev,
          outfits: prev.outfits.map(o => 
            o.id === outfitId ? { ...o, isGeneratingImage: false } : o
          )
        };
      });
    }
  };

  return (
    <div className="min-h-screen bg-[#FDFCFB] text-[#1A1A1A] font-sans selection:bg-[#E6E6E6]">
      {/* Header */}
      <header className="border-b border-black/5 px-6 py-8 md:px-12 md:py-12">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div>
            <h1 className="text-5xl md:text-7xl font-serif font-bold tracking-tight leading-none mb-4">
              Virtual <span className="italic">Stylist</span>
            </h1>
            <p className="text-lg text-black/60 max-w-md font-light">
              Upload a single item and let AI craft complete, professional outfits for every occasion.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs uppercase tracking-widest font-semibold text-black/40">
            <span>Powered by Gemini</span>
            <div className="w-12 h-[1px] bg-black/10"></div>
            <span>v1.0</span>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-12 md:px-12">
        {/* Upload Section */}
        {!analysis && !isAnalyzing && (
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="max-w-2xl mx-auto"
          >
            <div 
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                "relative group cursor-pointer border-2 border-dashed border-black/10 rounded-3xl p-12 transition-all duration-500",
                "hover:border-black/30 hover:bg-black/[0.02]",
                uploadedImage ? "border-solid border-black/20" : ""
              )}
            >
              <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleImageUpload} 
                className="hidden" 
                accept="image/*"
              />
              
              {uploadedImage ? (
                <div className="space-y-8">
                  <div className="relative aspect-[3/4] w-full max-w-xs mx-auto overflow-hidden rounded-2xl shadow-2xl">
                    <img src={uploadedImage} alt="Uploaded item" className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <Camera className="text-white w-12 h-12" />
                    </div>
                  </div>
                  <div className="text-center space-y-4">
                    <p className="text-sm uppercase tracking-widest font-bold">Item Ready</p>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        analyzeItem();
                      }}
                      className="w-full bg-black text-white rounded-full py-5 px-8 flex items-center justify-center gap-3 hover:scale-[1.02] active:scale-[0.98] transition-transform shadow-xl"
                    >
                      <Sparkles className="w-5 h-5" />
                      Generate Outfits
                    </button>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        setUploadedImage(null);
                      }}
                      className="text-xs text-black/40 hover:text-black transition-colors uppercase tracking-widest font-bold"
                    >
                      Choose another photo
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-center space-y-6 py-12">
                  <div className="w-20 h-20 bg-black/5 rounded-full flex items-center justify-center mx-auto group-hover:scale-110 transition-transform duration-500">
                    <Upload className="w-8 h-8 text-black/40" />
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-2xl font-serif italic">Upload your piece</h3>
                    <p className="text-black/40 font-light">Drag and drop or click to browse</p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-3 pt-4">
                    {['Dresses', 'Skirts', 'Jackets', 'Accessories'].map(tag => (
                      <span key={tag} className="px-4 py-1.5 bg-black/5 rounded-full text-[10px] uppercase tracking-widest font-bold text-black/60">
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}

        {/* Loading State */}
        {isAnalyzing && (
          <div className="flex flex-col items-center justify-center py-32 space-y-8">
            <div className="relative">
              <div className="w-24 h-24 border-t-2 border-black rounded-full animate-spin"></div>
              <Sparkles className="absolute inset-0 m-auto w-8 h-8 text-black animate-pulse" />
            </div>
            <div className="text-center space-y-2">
              <h3 className="text-2xl font-serif italic">Analyzing your style...</h3>
              <p className="text-black/40 animate-pulse">Our AI stylist is curating the perfect combinations</p>
            </div>
          </div>
        )}

        {/* Error State */}
        {error && (
          <div className="max-w-md mx-auto bg-red-50 border border-red-100 rounded-2xl p-6 text-center space-y-4">
            <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
            <p className="text-red-800 font-medium">{error}</p>
            <button 
              onClick={() => {
                setError(null);
                setUploadedImage(null);
              }}
              className="text-xs uppercase tracking-widest font-bold text-red-600 hover:text-red-800"
            >
              Try again
            </button>
          </div>
        )}

        {/* Results Section */}
        {analysis && (
          <div className="space-y-24">
            {/* Analysis Summary */}
            <section className="grid md:grid-cols-2 gap-12 items-center">
              <div className="relative aspect-[3/4] max-w-sm mx-auto md:ml-0 overflow-hidden rounded-3xl shadow-2xl">
                <img src={uploadedImage!} alt="Original item" className="w-full h-full object-cover" />
                <div className="absolute bottom-6 left-6 right-6 p-4 bg-white/90 backdrop-blur-sm rounded-2xl border border-white/20">
                  <p className="text-[10px] uppercase tracking-widest font-bold text-black/40 mb-1">Detected Item</p>
                  <p className="font-serif italic text-lg">{analysis.itemName}</p>
                </div>
              </div>
              
              <div className="space-y-8">
                <div className="space-y-4">
                  <h2 className="text-4xl font-serif italic">Style Profile</h2>
                  <p className="text-lg text-black/60 leading-relaxed font-light">
                    {analysis.styleDescription}
                  </p>
                </div>
                
                <div className="space-y-4">
                  <p className="text-xs uppercase tracking-widest font-bold text-black/40">Color Palette</p>
                  <div className="flex gap-3">
                    {analysis.colorPalette.map((color, i) => (
                      <div key={i} className="group relative">
                        <div 
                          className="w-12 h-12 rounded-full border border-black/5 shadow-sm"
                          style={{ backgroundColor: color }}
                        />
                        <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 text-[8px] opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap uppercase tracking-tighter font-bold">
                          {color}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <button 
                  onClick={() => {
                    setAnalysis(null);
                    setUploadedImage(null);
                  }}
                  className="flex items-center gap-2 text-xs uppercase tracking-widest font-bold hover:gap-4 transition-all"
                >
                  Start over <RefreshCw className="w-3 h-3" />
                </button>
              </div>
            </section>

            {/* Outfits Grid */}
            <section className="space-y-12">
              <div className="flex items-center justify-between">
                <h2 className="text-3xl font-serif italic">Curated Recommendations</h2>
                <div className="hidden md:flex gap-2">
                  <div className="w-2 h-2 rounded-full bg-black"></div>
                  <div className="w-2 h-2 rounded-full bg-black/20"></div>
                  <div className="w-2 h-2 rounded-full bg-black/20"></div>
                </div>
              </div>

              <div className="grid lg:grid-cols-3 gap-8">
                <AnimatePresence mode="popLayout">
                  {analysis.outfits.map((outfit, index) => (
                    <motion.div 
                      key={outfit.id}
                      initial={{ opacity: 0, y: 30 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: index * 0.1 }}
                      className="group flex flex-col h-full bg-white border border-black/5 rounded-[40px] overflow-hidden hover:shadow-2xl transition-all duration-500"
                    >
                      {/* Outfit Image */}
                      <div className="relative aspect-square bg-[#F5F5F5] overflow-hidden">
                        {outfit.isGeneratingImage ? (
                          <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center space-y-4">
                            <div className="w-12 h-12 border-2 border-black/10 border-t-black rounded-full animate-spin"></div>
                            <p className="text-[10px] uppercase tracking-widest font-bold text-black/40">Visualizing outfit...</p>
                          </div>
                        ) : outfit.imageUrl ? (
                          <img 
                            src={outfit.imageUrl} 
                            alt={outfit.name} 
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                          />
                        ) : (
                          <div className="absolute inset-0 flex items-center justify-center text-black/20">
                            <Camera className="w-12 h-12" />
                          </div>
                        )}
                        
                        {/* Type Badge */}
                        <div className="absolute top-6 left-6">
                          <span className="px-4 py-1.5 bg-white/90 backdrop-blur-sm rounded-full text-[10px] uppercase tracking-widest font-bold shadow-sm">
                            {outfit.type}
                          </span>
                        </div>

                        {/* Refine Trigger */}
                        {!outfit.isGeneratingImage && outfit.imageUrl && (
                          <button 
                            onClick={() => setRefiningId(refiningId === outfit.id ? null : outfit.id)}
                            className="absolute bottom-6 right-6 w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-lg hover:scale-110 active:scale-95 transition-all"
                          >
                            <Edit3 className="w-5 h-5" />
                          </button>
                        )}

                        {/* Refine Input Overlay */}
                        <AnimatePresence>
                          {refiningId === outfit.id && (
                            <motion.div 
                              initial={{ opacity: 0, y: 20 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: 20 }}
                              className="absolute inset-x-6 bottom-6 p-4 bg-white rounded-2xl shadow-2xl border border-black/5"
                            >
                              <div className="flex gap-2">
                                <input 
                                  type="text"
                                  value={refinePrompt}
                                  onChange={(e) => setRefinePrompt(e.target.value)}
                                  placeholder="e.g. Add silver jewelry..."
                                  className="flex-1 text-sm bg-black/5 rounded-xl px-4 py-2 focus:outline-none focus:ring-1 ring-black/10"
                                  onKeyDown={(e) => e.key === 'Enter' && refineOutfit(outfit.id)}
                                />
                                <button 
                                  onClick={() => refineOutfit(outfit.id)}
                                  className="w-10 h-10 bg-black text-white rounded-xl flex items-center justify-center hover:bg-black/80 transition-colors"
                                >
                                  <Send className="w-4 h-4" />
                                </button>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>

                      {/* Outfit Info */}
                      <div className="p-8 flex-1 flex flex-col">
                        <div className="mb-6">
                          <h3 className="text-2xl font-serif italic mb-2">{outfit.name}</h3>
                          <div className="w-12 h-[2px] bg-black/10"></div>
                        </div>
                        
                        <div className="flex-1 prose prose-sm prose-neutral">
                          <div className="text-black/60 font-light leading-relaxed">
                            <Markdown>
                              {outfit.description}
                            </Markdown>
                          </div>
                        </div>

                        <div className="mt-8 pt-6 border-t border-black/5 flex items-center justify-between">
                          <span className="text-[10px] uppercase tracking-widest font-bold text-black/40">Complete Look</span>
                          <CheckCircle2 className="w-4 h-4 text-black/20" />
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="mt-32 border-t border-black/5 px-6 py-12 md:px-12 text-center">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="flex justify-center gap-8">
            <a href="#" className="text-[10px] uppercase tracking-widest font-bold text-black/40 hover:text-black transition-colors">Instagram</a>
            <a href="#" className="text-[10px] uppercase tracking-widest font-bold text-black/40 hover:text-black transition-colors">Pinterest</a>
            <a href="#" className="text-[10px] uppercase tracking-widest font-bold text-black/40 hover:text-black transition-colors">Terms</a>
          </div>
          <p className="text-[10px] uppercase tracking-widest font-bold text-black/20">
            &copy; 2026 Virtual Stylist AI. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}
