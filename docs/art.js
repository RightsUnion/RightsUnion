const icons = {
 home:'M3 10l9-7 9 7v10H15v-7H9v7H3z',
 company:'M3 21V4h12v17M15 10h6v11M1 21h22M7 8h1m3 0h.2M7 12h1m3 0h.2M8 21v-5h3v5',
 focus:'M3 5h7l2 3h9v12H3z M3 11h18',
 saved:'M6 3h12v18l-6-4-6 4z',
 about:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v6m0-10v.5',
 search:'M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
 pen:'M4 16L17 3l4 4L8 20l-5 1zM14 6l4 4',
 menu:'M3 5h18M3 12h18M3 19h18',
 right:'M9 6l6 6-6 6',arrow:'M4 12h16m-6-6 6 6-6 6',
 sort:'M4 6h16M4 12h11M4 18h6',
 link:'M9 14l6-5M7 10l-3 3a5 5 0 0 0 7 7l3-3m-4-10 3-3a5 5 0 1 1 7 7l-3 3',
 clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
 bag:'M4 8h16l1 13H3zM8 10V6a4 4 0 0 1 8 0v4',
 work:'M3 7h18v13H3zM8 7V4h8v3M3 12q9 4 18 0M12 12v3',
 shop:'M4 12v9h16v-9M2 10l3-7h14l3 7q-2 5-5 1-2 4-5 0-3 4-5 0-3 4-5-1M9 21v-6h6v6',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
 back:'M20 12H4m6-6-6 6 6 6',down:'M6 10l6 6 6-6',check:'M4 12l5 5L20 6'
};
function icon(key){return '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75"><path d="'+icons[key]+'"/></svg>'}
Object.assign(icons,{
 download:'M12 3v12M6 9l6 6 6-6M3 15v6h18v-6',
 dots:'M4 12h.01M12 12h.01M20 12h.01',
 copy:'M9 9h12v12H9ZM15 6V3H3v12h3',
 trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
 pin:'M15 3l6 6-3 1-5 5v5l-9-9h5l5-5zM9 15l-6 6',
 refresh:'M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-14-4M4 13a8 8 0 0 0 14 4',
 next:'M5 12h14m-6-6 6 6-6 6',
 external:'M5 19 19 5M7 5h12v12',
 plus:'M5 12h14M12 5v14',close:'M5 5l14 14M5 19 19 5',
 clip:'m9 13 7-7a2 2 0 0 1 3 3l-9 9a4 4 0 0 1-6-6L14 2m7 8-10 10a6 6 0 1 1-8-9l7-7',
 message:'M4 17 3 22l6-3h8a5 5 0 0 0 5-5V8a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v5q0 3 2 4ZM7 11h.1m5 0h.1m5 0h.1',
 scale:'M12 3v17M7 21h10M3 6h18M5 6l-4 9h8zm14 0-4 9h8zM1 15q4 5 8 0m6 0q4 5 8 0',
 eye:'M2 12q10-16 20 0-10 16-20 0ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 upload:'M3 15v6h18v-6M12 16V3m-6 6 6-6 6 6'
})
const fileArt=`<svg class="folders" aria-hidden="true" viewBox="0 0 214 108" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">
 <path d="M3 93h209M39 90l10-70h46l8 8h87q5 0 4 6l-7 59z" fill="var(--paper)"/>
 <path d="m45 26 137 7q7 0 6 7l-6 54H34z" fill="var(--paper)"/>
 <path d="m30 94 10-60h43l6 7h94l-7 53z" fill="var(--paper)"/>
 <path d="m45 94 4-49h120l7 49z" fill="var(--paper)"/>
 <path d="m24 94 9-44h36l6 6h90l7 38zM79 69h48v14H79z" fill="var(--paper)"/>
 <path d="M85 76h36M31 98h135"/>
 <g fill="var(--red)"><path d="m105 23 18 1 1 11-21-1zM51 45l18 1 1 11-21-1z"/></g>
 <path d="M109 29q5-6 1-12c-5-12 14-11 9 0q-4 7-1 12M55 51q5-7 1-12c-5-12 14-11 9 0q-4 7-1 12"/>
</svg>`
