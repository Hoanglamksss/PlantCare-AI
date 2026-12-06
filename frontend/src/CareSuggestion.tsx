import { useEffect, useState } from 'react';
import { request, displayError, type Plant } from './api';
import { Card, Skeleton } from './Feedback';
import { ErrorNotice } from './ui';
type Suggestion = {
  temperature: number;
  rain: number;
  provider: 'open-meteo' | 'met-no';
  advice: string;
  source: 'guide' | 'model';
};

export function CareSuggestion({
  plants,
  onExpired,
}: {
  plants: Plant[];
  onExpired: () => void;
}) {
  const [region, setRegion] = useState(''),
    [plantId, setPlantId] = useState(''),
    [weather, setWeather] = useState<Suggestion>(),
    [error, setError] = useState(''),
    [revision, retry] = useState(0);
  const plant = plants.find(p => p.id === plantId) ?? plants[0];
  const selectedId = plant?.id;
  useEffect(() => {
    setWeather(undefined);
    setError('');
    if (!region || !selectedId) return;
    const c = new AbortController();
    request<Suggestion>('/tasks/suggestion', {
      method: 'POST',
      body: {
        region,
        plantId: selectedId
      },
      signal: c.signal
    }).then(w => {
      if (!c.signal.aborted) setWeather(w);
    }).catch(e => {
      if (!c.signal.aborted) setError(displayError(e, onExpired));
    });
    return () => c.abort();
  }, [region, selectedId, revision, onExpired]);
  if (!plant) return null;
  return <Card className="care-suggestion"><h2>Gợi ý AI</h2><div className="schedule-form-row"><label className="field">Cây<select value={plant.id} onChange={e => setPlantId(e.target.value)}>{plants.map(p => <option key={p.id} value={p.id}>{p.nickname}</option>)}</select></label>
    <label className="field">Thời tiết khu vực<select value={region} onChange={e => setRegion(e.target.value)}><option value="">Chọn khu vực</option><option value="hanoi">Hà Nội</option><option value="danang">Đà Nẵng</option><option value="hcm">TP. Hồ Chí Minh</option></select></label></div>
    {region && !weather && !error && <Skeleton label="Đang tải thời tiết" />}{error && <><ErrorNotice message={error} /><button className="text-button" onClick={() => retry(v => v + 1)}>Thử lại thời tiết</button></>}
    <p><strong>{plant.nickname} · {plant.speciesName}</strong></p><p>{weather?.advice ?? (!region ? 'Chọn khu vực để nhận gợi ý phù hợp với cây hôm nay.' : '')}</p>
    {weather && <small>{weather.source === 'guide' ? 'Hướng dẫn có sẵn' : 'Trợ lý AI'} · Dữ liệu từ <a href={weather.provider === 'met-no' ? 'https://api.met.no/' : 'https://open-meteo.com/'} target="_blank" rel="noreferrer">{weather.provider === 'met-no' ? 'MET Norway' : 'Open-Meteo'}</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>) · {weather.temperature} °C · Mưa {weather.rain} mm</small>}</Card>;
}
