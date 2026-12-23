// Runs in the document before the first paint (`__root.tsx`): the grids of
// posters come already in the size this device keeps (#2942), which the
// server cannot know. Apart from the store, so the entry carries only this.

export const POSTER_SIZE_KEY = 'finder.posters'

export const POSTER_SIZE_SCRIPT = `try{var s=localStorage.getItem('${POSTER_SIZE_KEY}');if(s==='large'||s==='small')document.documentElement.dataset.posters=s}catch(e){}`
