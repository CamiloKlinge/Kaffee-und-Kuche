import React, { useState, useEffect } from 'react';
import { Star, GripVertical, Plus, X, Coffee, Heart, DollarSign, RefreshCw, Link, AlertCircle } from 'lucide-react';

const CoffeeRanker = () => {
  const [places, setPlaces] = useState([]);
  const [isAddingPlace, setIsAddingPlace] = useState(false);
  const [draggedItem, setDraggedItem] = useState(null);
  const [newPlace, setNewPlace] = useState({
    name: '',
    address: '',
    photo: '',
    ratings: { coffee: 0, ambiance: 0, price: 0 },
    overallRating: 0
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [mapsListUrl, setMapsListUrl] = useState('');
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [syncStatus, setSyncStatus] = useState(null);
  const [manualImportText, setManualImportText] = useState('');

  // Load places from storage on mount
  useEffect(() => {
    loadPlaces();
    loadSavedMapsUrl();
  }, []);

  const loadSavedMapsUrl = async () => {
    try {
      const result = await window.storage.get('maps-list-url');
      if (result) {
        setMapsListUrl(result.value);
      }
    } catch (error) {
      console.log('No saved Maps URL');
    }
  };

  const saveMapsUrl = async (url) => {
    try {
      await window.storage.set('maps-list-url', url);
      setMapsListUrl(url);
    } catch (error) {
      console.error('Failed to save Maps URL:', error);
    }
  };

  const loadPlaces = async () => {
    try {
      const result = await window.storage.list('place:');
      if (result && result.keys) {
        const loadedPlaces = await Promise.all(
          result.keys.map(async (key) => {
            const data = await window.storage.get(key);
            return data ? JSON.parse(data.value) : null;
          })
        );
        setPlaces(loadedPlaces.filter(p => p !== null).sort((a, b) => a.order - b.order));
      }
    } catch (error) {
      console.log('No saved places found, starting fresh');
    }
    setIsLoading(false);
  };

  const savePlaces = async (updatedPlaces) => {
    try {
      // Save each place individually
      for (let i = 0; i < updatedPlaces.length; i++) {
        const place = { ...updatedPlaces[i], order: i };
        await window.storage.set(`place:${place.id}`, JSON.stringify(place));
      }
    } catch (error) {
      console.error('Failed to save places:', error);
    }
  };

  const addPlace = async () => {
    if (!newPlace.name.trim()) return;

    const place = {
      ...newPlace,
      id: Date.now().toString(),
      order: places.length
    };

    const updatedPlaces = [...places, place];
    setPlaces(updatedPlaces);
    await savePlaces(updatedPlaces);
    
    setNewPlace({
      name: '',
      address: '',
      photo: '',
      ratings: { coffee: 0, ambiance: 0, price: 0 },
      overallRating: 0
    });
    setIsAddingPlace(false);
  };

  const updateRating = async (placeId, ratingType, value) => {
    const updatedPlaces = places.map(place => {
      if (place.id === placeId) {
        const updatedRatings = ratingType === 'overall' 
          ? { ...place.ratings }
          : { ...place.ratings, [ratingType]: value };
        
        return {
          ...place,
          ratings: updatedRatings,
          overallRating: ratingType === 'overall' ? value : place.overallRating
        };
      }
      return place;
    });
    
    setPlaces(updatedPlaces);
    await savePlaces(updatedPlaces);
  };

  const deletePlace = async (placeId) => {
    try {
      await window.storage.delete(`place:${placeId}`);
      const updatedPlaces = places.filter(p => p.id !== placeId);
      setPlaces(updatedPlaces);
      await savePlaces(updatedPlaces);
    } catch (error) {
      console.error('Failed to delete place:', error);
    }
  };

  const extractListId = (url) => {
    // Extract list ID from various Google Maps URL formats
    const patterns = [
      /\/maps\/.*\/list\/([^/?]+)/,
      /maps\.app\.goo\.gl\/([^/?]+)/,
      /data=.*!4m([0-9]+)!3m([0-9]+)!1s([^!]+)/
    ];
    
    for (const pattern of patterns) {
      const match = url.match(pattern);
      if (match) return match[match.length - 1];
    }
    return null;
  };

  const syncWithGoogleMaps = async () => {
    if (!mapsListUrl.trim()) {
      setSyncStatus({ type: 'error', message: 'Voer eerst een Google Maps lijst URL in' });
      return;
    }

    setIsSyncing(true);
    setSyncStatus({ type: 'info', message: 'Bezig met ophalen van plekken...' });

    try {
      // Fetch the Google Maps list page
      const response = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(mapsListUrl)}`);
      const html = await response.text();
      
      // Parse place names and addresses from the HTML
      const places = parseGoogleMapsHTML(html);
      
      if (places.length > 0) {
        await importPlaces(places);
        setSyncStatus({ 
          type: 'success', 
          message: `${places.length} plekken succesvol geïmporteerd!` 
        });
      } else {
        setSyncStatus({ 
          type: 'error', 
          message: 'Geen plekken gevonden. Probeer de handmatige import hieronder.' 
        });
      }
      
    } catch (error) {
      console.error('Sync error:', error);
      setSyncStatus({ 
        type: 'error', 
        message: 'Automatische import mislukt. Gebruik de handmatige methode hieronder.' 
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const parseGoogleMapsHTML = (html) => {
    const places = [];
    
    // Try to find JSON data in the page
    const jsonMatch = html.match(/window\.APP_INITIALIZATION_STATE=(\[.+?\]);/);
    if (jsonMatch) {
      try {
        const data = JSON.parse(jsonMatch[1]);
        // Navigate the complex Google Maps data structure
        // This structure may vary, so we'll try multiple approaches
        const extractPlaces = (obj) => {
          if (Array.isArray(obj)) {
            obj.forEach(extractPlaces);
          } else if (obj && typeof obj === 'object') {
            if (obj.title && typeof obj.title === 'string') {
              places.push({
                name: obj.title,
                address: obj.address || obj.location || '',
              });
            }
            Object.values(obj).forEach(extractPlaces);
          }
        };
        extractPlaces(data);
      } catch (e) {
        console.error('Failed to parse JSON:', e);
      }
    }
    
    return places;
  };

  const importPlaces = async (newPlaces) => {
    const importedPlaces = newPlaces.map((place, i) => ({
      id: Date.now().toString() + '-' + i,
      name: place.name,
      address: place.address || '',
      photo: place.photo || '',
      ratings: { coffee: 0, ambiance: 0, price: 0 },
      overallRating: 0,
      order: places.length + i
    }));

    const updatedPlaces = [...places, ...importedPlaces];
    setPlaces(updatedPlaces);
    await savePlaces(updatedPlaces);
  };

  const parseManualInput = (text) => {
    // Parse manual text input - expecting format like:
    // Place Name 1
    // Address 1
    // 
    // Place Name 2
    // Address 2
    const lines = text.split('\n').map(line => line.trim()).filter(line => line);
    const places = [];
    
    for (let i = 0; i < lines.length; i += 2) {
      if (lines[i]) {
        places.push({
          name: lines[i],
          address: lines[i + 1] || '',
          photo: ''
        });
      }
    }
    
    return places;
  };

  const handleManualImport = async (text) => {
    if (!text.trim()) {
      setSyncStatus({ type: 'error', message: 'Voer eerst plekken in' });
      return;
    }

    const parsedPlaces = parseManualInput(text);
    
    if (parsedPlaces.length > 0) {
      await importPlaces(parsedPlaces);
      setSyncStatus({ 
        type: 'success', 
        message: `${parsedPlaces.length} plekken succesvol toegevoegd!` 
      });
      setShowImportDialog(false);
    } else {
      setSyncStatus({ type: 'error', message: 'Geen plekken gevonden in de tekst' });
    }
  };



  const handleDragStart = (e, index) => {
    setDraggedItem(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e, index) => {
    e.preventDefault();
    if (draggedItem === null || draggedItem === index) return;

    const newPlaces = [...places];
    const draggedPlace = newPlaces[draggedItem];
    newPlaces.splice(draggedItem, 1);
    newPlaces.splice(index, 0, draggedPlace);

    setPlaces(newPlaces);
    setDraggedItem(index);
  };

  const handleDragEnd = async () => {
    await savePlaces(places);
    setDraggedItem(null);
  };

  const StarRating = ({ value, onChange, size = 20 }) => (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          size={size}
          className={`cursor-pointer transition-all ${
            star <= value 
              ? 'fill-amber-600 text-amber-600' 
              : 'text-stone-300 hover:text-amber-400'
          }`}
          onClick={() => onChange(star)}
        />
      ))}
    </div>
  );

  if (isLoading) {
    return (
      <div className="min-h-screen bg-stone-100 flex items-center justify-center">
        <div className="text-stone-600 text-xl font-serif">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-stone-50 to-orange-50">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600;700;900&family=Crimson+Text:ital,wght@0,400;0,600;1,400&display=swap');
        
        body {
          font-family: 'Crimson Text', serif;
        }
        
        .title-font {
          font-family: 'Playfair Display', serif;
        }
        
        .card-hover {
          transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        }
        
        .card-hover:hover {
          transform: translateY(-4px);
          box-shadow: 0 20px 40px rgba(0, 0, 0, 0.12);
        }
        
        .drag-handle {
          cursor: grab;
        }
        
        .drag-handle:active {
          cursor: grabbing;
        }
        
        .bg-pattern {
          background-image: 
            repeating-linear-gradient(45deg, transparent, transparent 10px, rgba(0,0,0,.02) 10px, rgba(0,0,0,.02) 20px);
        }
        
        .image-placeholder {
          background: linear-gradient(135deg, #d4a574 0%, #c49060 100%);
        }
      `}</style>

      {/* Header */}
      <div className="bg-pattern border-b-4 border-amber-900 shadow-lg">
        <div className="max-w-6xl mx-auto px-6 py-12">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="title-font text-6xl font-black text-amber-900 mb-2 tracking-tight">
                Kaffee und Kuche
              </h1>
              <p className="text-xl text-stone-700 italic">De Olympische spelen voor de levensgenieters!</p>
            </div>
            <Coffee size={64} className="text-amber-800 opacity-30" />
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-12">
        {/* Sync Status */}
        {syncStatus && (
          <div className={`mb-6 p-4 rounded-lg border-2 ${
            syncStatus.type === 'error' ? 'bg-red-50 border-red-300 text-red-800' :
            syncStatus.type === 'success' ? 'bg-green-50 border-green-300 text-green-800' :
            'bg-blue-50 border-blue-300 text-blue-800'
          }`}>
            <div className="flex items-center gap-3">
              <AlertCircle size={20} />
              <span className="font-semibold">{syncStatus.message}</span>
              <button 
                onClick={() => setSyncStatus(null)}
                className="ml-auto text-current opacity-70 hover:opacity-100"
              >
                <X size={20} />
              </button>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="mb-8 flex gap-4 flex-wrap">
          {!isAddingPlace ? (
            <>
              <button
                onClick={() => setIsAddingPlace(true)}
                className="bg-amber-900 hover:bg-amber-800 text-stone-50 px-8 py-4 rounded-lg shadow-lg transition-all flex items-center gap-3 text-lg font-semibold title-font"
              >
                <Plus size={24} />
                Nieuwe plek toevoegen
              </button>
              
              <button
                onClick={() => setShowImportDialog(!showImportDialog)}
                className="bg-stone-700 hover:bg-stone-600 text-stone-50 px-8 py-4 rounded-lg shadow-lg transition-all flex items-center gap-3 text-lg font-semibold title-font"
              >
                <RefreshCw size={24} className={isSyncing ? 'animate-spin' : ''} />
                Sync met Google Maps
              </button>
            </>
          ) : (
            <div className="bg-white rounded-xl shadow-xl p-8 border-2 border-amber-200">
              <h3 className="title-font text-2xl font-bold text-amber-900 mb-6">Nieuwe plek</h3>
              
              <div className="space-y-4 mb-6">
                <input
                  type="text"
                  placeholder="Naam van de zaak"
                  value={newPlace.name}
                  onChange={(e) => setNewPlace({...newPlace, name: e.target.value})}
                  className="w-full px-4 py-3 border-2 border-stone-300 rounded-lg text-lg focus:border-amber-600 focus:outline-none"
                />
                
                <input
                  type="text"
                  placeholder="Adres"
                  value={newPlace.address}
                  onChange={(e) => setNewPlace({...newPlace, address: e.target.value})}
                  className="w-full px-4 py-3 border-2 border-stone-300 rounded-lg focus:border-amber-600 focus:outline-none"
                />
                
                <input
                  type="text"
                  placeholder="Foto URL (optioneel)"
                  value={newPlace.photo}
                  onChange={(e) => setNewPlace({...newPlace, photo: e.target.value})}
                  className="w-full px-4 py-3 border-2 border-stone-300 rounded-lg focus:border-amber-600 focus:outline-none"
                />
              </div>

              <div className="flex gap-3">
                <button
                  onClick={addPlace}
                  className="bg-amber-900 hover:bg-amber-800 text-white px-6 py-3 rounded-lg transition-all font-semibold"
                >
                  Toevoegen
                </button>
                <button
                  onClick={() => setIsAddingPlace(false)}
                  className="bg-stone-300 hover:bg-stone-400 text-stone-800 px-6 py-3 rounded-lg transition-all font-semibold"
                >
                  Annuleren
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Import Dialog */}
        {showImportDialog && (
          <div className="bg-white rounded-xl shadow-xl p-8 border-2 border-stone-700 mb-8">
            <div className="flex justify-between items-start mb-6">
              <h3 className="title-font text-2xl font-bold text-stone-900">
                <Link className="inline-block mr-2" size={24} />
                Google Maps importeren
              </h3>
              <button 
                onClick={() => setShowImportDialog(false)}
                className="text-stone-400 hover:text-stone-600"
              >
                <X size={24} />
              </button>
            </div>

            {/* Method 1: Automatic URL Import */}
            <div className="mb-8">
              <h4 className="font-bold text-stone-800 mb-3 text-lg">🔗 Methode 1: Automatisch (experimenteel)</h4>
              <div className="flex gap-2 mb-2">
                <input
                  type="text"
                  value={mapsListUrl}
                  onChange={(e) => setMapsListUrl(e.target.value)}
                  onBlur={(e) => saveMapsUrl(e.target.value)}
                  placeholder="https://maps.app.goo.gl/..."
                  className="flex-1 px-4 py-3 border-2 border-stone-300 rounded-lg focus:border-stone-700 focus:outline-none"
                />
                <button
                  onClick={syncWithGoogleMaps}
                  disabled={isSyncing}
                  className="bg-stone-700 hover:bg-stone-600 disabled:bg-stone-400 text-white px-6 py-3 rounded-lg transition-all font-semibold"
                >
                  {isSyncing ? 'Bezig...' : 'Proberen'}
                </button>
              </div>
              <p className="text-sm text-stone-500">Plak je Google Maps lijst URL en klik op "Proberen"</p>
            </div>

            {/* Method 2: Manual Paste */}
            <div className="bg-amber-50 border-2 border-amber-200 rounded-lg p-6">
              <h4 className="font-bold text-amber-900 mb-3 text-lg">✍️ Methode 2: Handmatig kopiëren (aanbevolen)</h4>
              
              <div className="bg-white rounded-lg p-4 mb-4 border border-amber-300">
                <p className="text-stone-700 mb-3"><strong>Zo werkt het:</strong></p>
                <ol className="space-y-2 text-stone-600 text-sm">
                  <li className="flex gap-2">
                    <span className="font-bold text-amber-900">1.</span>
                    <span>Open je <a href={mapsListUrl || 'https://www.google.com/maps'} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">Google Maps lijst</a></span>
                  </li>
                  <li className="flex gap-2">
                    <span className="font-bold text-amber-900">2.</span>
                    <span>Selecteer en kopieer de plekken (naam + adres van elke plek)</span>
                  </li>
                  <li className="flex gap-2">
                    <span className="font-bold text-amber-900">3.</span>
                    <span>Plak ze in het vak hieronder</span>
                  </li>
                </ol>
              </div>

              <div className="mb-4">
                <label className="block text-stone-700 font-semibold mb-2">
                  Plak je plekken hier (elke regel is een naam of adres):
                </label>
                <textarea
                  value={manualImportText}
                  onChange={(e) => setManualImportText(e.target.value)}
                  placeholder={"Bakkerij De Smulpaap\nKerkstraat 12, Amsterdam\n\nCoffee & Co\nPrinsengracht 45, Amsterdam\n\n..."}
                  rows={10}
                  className="w-full px-4 py-3 border-2 border-amber-300 rounded-lg focus:border-amber-600 focus:outline-none font-mono text-sm"
                />
                <p className="text-xs text-stone-500 mt-2">
                  💡 Tip: Zet de naam op regel 1, het adres op regel 2, laat regel 3 leeg, en herhaal voor de volgende plek
                </p>
              </div>

              <button
                onClick={() => {
                  handleManualImport(manualImportText);
                  setManualImportText('');
                }}
                className="bg-amber-900 hover:bg-amber-800 text-white px-6 py-3 rounded-lg transition-all font-semibold w-full"
              >
                Importeer {manualImportText.trim() ? `(~${Math.ceil(manualImportText.split('\n').filter(l => l.trim()).length / 2)} plekken)` : ''}
              </button>
            </div>
          </div>
        )}

        {/* Places List */}
        {places.length === 0 ? (
          <div className="bg-white rounded-xl shadow-lg p-16 text-center border-2 border-dashed border-stone-300">
            <Coffee size={64} className="mx-auto mb-4 text-stone-400" />
            <p className="text-2xl text-stone-600 title-font">Nog geen plekken toegevoegd</p>
            <p className="text-lg text-stone-500 mt-2">Begin met het toevoegen van je favoriete koffieplekjes!</p>
          </div>
        ) : (
          <div className="space-y-4">
            {places.map((place, index) => (
              <div
                key={place.id}
                draggable
                onDragStart={(e) => handleDragStart(e, index)}
                onDragOver={(e) => handleDragOver(e, index)}
                onDragEnd={handleDragEnd}
                className={`bg-white rounded-xl shadow-lg overflow-hidden card-hover border-2 border-stone-200 ${
                  draggedItem === index ? 'opacity-50' : ''
                }`}
              >
                <div className="flex">
                  {/* Drag Handle */}
                  <div className="bg-amber-100 w-16 flex items-center justify-center drag-handle border-r-2 border-amber-200">
                    <div className="text-center">
                      <div className="title-font text-2xl font-bold text-amber-900 mb-1">#{index + 1}</div>
                      <GripVertical className="text-amber-700 mx-auto" size={24} />
                    </div>
                  </div>

                  {/* Image */}
                  <div className="w-48 h-48 flex-shrink-0">
                    {place.photo ? (
                      <img 
                        src={place.photo} 
                        alt={place.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full image-placeholder flex items-center justify-center">
                        <Coffee size={48} className="text-amber-950 opacity-40" />
                      </div>
                    )}
                  </div>

                  {/* Content */}
                  <div className="flex-1 p-6">
                    <div className="flex justify-between items-start mb-4">
                      <div className="flex-1">
                        <h3 className="title-font text-2xl font-bold text-amber-900 mb-1">
                          {place.name}
                        </h3>
                        <p className="text-stone-600 text-lg">{place.address}</p>
                      </div>
                      <button
                        onClick={() => deletePlace(place.id)}
                        className="text-stone-400 hover:text-red-600 transition-colors p-2"
                      >
                        <X size={24} />
                      </button>
                    </div>

                    {/* Overall Rating */}
                    <div className="mb-4 pb-4 border-b-2 border-stone-200">
                      <div className="flex items-center gap-3">
                        <span className="text-stone-700 font-semibold text-lg w-32">Algemeen:</span>
                        <StarRating
                          value={place.overallRating}
                          onChange={(value) => updateRating(place.id, 'overall', value)}
                          size={24}
                        />
                      </div>
                    </div>

                    {/* Criteria Ratings */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-3">
                        <Coffee size={20} className="text-amber-700" />
                        <span className="text-stone-700 font-semibold w-28">Koffie:</span>
                        <StarRating
                          value={place.ratings.coffee}
                          onChange={(value) => updateRating(place.id, 'coffee', value)}
                        />
                      </div>

                      <div className="flex items-center gap-3">
                        <Heart size={20} className="text-rose-600" />
                        <span className="text-stone-700 font-semibold w-28">Sfeer:</span>
                        <StarRating
                          value={place.ratings.ambiance}
                          onChange={(value) => updateRating(place.id, 'ambiance', value)}
                        />
                      </div>

                      <div className="flex items-center gap-3">
                        <DollarSign size={20} className="text-green-700" />
                        <span className="text-stone-700 font-semibold w-28">Prijs:</span>
                        <StarRating
                          value={place.ratings.price}
                          onChange={(value) => updateRating(place.id, 'price', value)}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="text-center py-8 text-stone-500 border-t-2 border-stone-200 bg-white mt-16">
        <p className="text-lg italic mb-2">Sleep kaarten om de volgorde aan te passen</p>
        <p className="text-base font-semibold text-amber-800">"Winners can be last, and the last can be winners"</p>
      </div>
    </div>
  );
};

export default CoffeeRanker;
