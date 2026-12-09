import { cropLabels, isCropCode } from './api';
import './plant-photo.css';

/** Species illustrations never replace the private photographs in a plant's journal. */
export function PlantPhoto({ speciesCode, plantId, className = '' }: { speciesCode: string; plantId?: string; className?: string }) {
  const crop = isCropCode(speciesCode) ? speciesCode : null;
  return <span style={plantId ? { viewTransitionName: 'plant-' + plantId } : undefined} className={`plant-photo ${className}`} data-species={speciesCode}>
    <svg className="plant-illustration" viewBox="0 0 180 180" role="img" aria-label={`Minh họa cây ${crop ? cropLabels[crop].toLowerCase() : 'xanh'}`}>
      {speciesCode === 'tomato' ? <>
        <path d="M91 164V60M91 97 56 66M91 116l37-33" fill="none" stroke="#428d45" strokeWidth="6" strokeLinecap="round" />
        <ellipse cx="58" cy="62" rx="29" ry="13" transform="rotate(-24 58 62)" fill="#6dbb59" />
        <ellipse cx="125" cy="83" rx="29" ry="13" transform="rotate(26 125 83)" fill="#6dbb59" />
        <circle cx="103" cy="58" r="17" fill="#e5402e" /><circle cx="67" cy="116" r="20" fill="#df442d" /><circle cx="115" cy="136" r="19" fill="#ef5037" />
      </> : speciesCode === 'chili' ? <>
        <path d="M92 164V42M92 91 55 70M92 112l39-36" fill="none" stroke="#468c46" strokeWidth="6" strokeLinecap="round" />
        <ellipse cx="56" cy="69" rx="29" ry="13" transform="rotate(28 56 69)" fill="#69b95a" /><ellipse cx="126" cy="65" rx="29" ry="13" transform="rotate(-30 126 65)" fill="#62af55" />
        <path d="M58 86c19 3 20 35-7 58 5-21-3-36 7-58Z" fill="#eb543b" /><path d="M119 91c21-3 25 32 1 57 2-24-11-40-1-57Z" fill="#d93a2d" />
        <path d="m60 82 2-8m59 17-2-9" stroke="#397c3c" strokeWidth="5" strokeLinecap="round" />
      </> : speciesCode === 'cucumber' ? <>
        <path d="M89 164V42M89 95 49 66M89 114l44-40" fill="none" stroke="#4a9146" strokeWidth="6" strokeLinecap="round" />
        <path d="M89 73C36 66 31 26 42 20c34 1 51 21 47 53ZM94 91c8-45 46-63 59-43-3 29-28 49-59 43Z" fill="#67af55" />
        <rect x="43" y="87" width="29" height="68" rx="14.5" transform="rotate(-15 43 87)" fill="#438447" /><rect x="112" y="99" width="29" height="65" rx="14.5" transform="rotate(15 112 99)" fill="#67a34c" />
        <path d="m57 102 10 36m58-24-8 31" stroke="#9fc67b" strokeWidth="3" strokeLinecap="round" />
      </> : speciesCode === 'mint' ? <>
        <path d="M91 165V43M91 105 54 68M91 125l41-35" fill="none" stroke="#3f8b49" strokeWidth="5" strokeLinecap="round" />
        <path d="m91 78-19-14 5-7-8-9 8-7-3-9 17-18 17 18-3 9 8 7-8 9 5 7-19 14ZM79 111l-25-2 1-8-10-3 3-9-8-6 3-25 23 8 3 9 10 2-1 10 9 4-8 20ZM102 135l-3-25 9-1 1-10 10 1 5-9 25-1-5 24-9 4v11l-11 1-3 9-19-4Z" fill="#61ab5a" />
        <path d="M91 33v36M52 72l23 30m33 23 29-22" fill="none" stroke="#a0cc86" strokeWidth="2" strokeLinecap="round" />
      </> : <>
        <path d="M90 167V58M90 113 57 88M90 132l35-37" fill="none" stroke="#4e9c4b" strokeWidth="6" strokeLinecap="round" />
        <ellipse cx="90" cy="51" rx="24" ry="40" fill="#509c4e" />
        <ellipse cx="48" cy="91" rx="34" ry="19" transform="rotate(38 48 91)" fill="#59a952" />
        <ellipse cx="132" cy="91" rx="34" ry="19" transform="rotate(-38 132 91)" fill="#59a952" />
        <ellipse cx="60" cy="132" rx="19" ry="31" transform="rotate(-29 60 132)" fill="#70ba5d" />
        <ellipse cx="122" cy="132" rx="19" ry="31" transform="rotate(29 122 132)" fill="#70ba5d" />
      </>}
    </svg>
  </span>;
}
