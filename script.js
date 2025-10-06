// script.js - Full Pac-Man with sprites, full ghost AI (Blinky, Pinky, Inky, Clyde),
// frightened mode, levels, leaderboard (localStorage), popup username on game over.
// Expects these assets under /assets/:
//  - pacman.png       (sprite sheet for pacman directions/frames)
//  - ghosts.png       (sprite sheet for colored ghosts normal frames)
//  - frightened.png   (ghost frightened frames)
//  - dots.png         (optional pellet/energizer)
// If assets missing, code falls back to drawing shapes.

// --------------------------- CONFIG ---------------------------
const TILE = 20;            // tile size
const ROWS = 28;
const COLS = 28;
const HUD_HEIGHT = 24;

const CANVAS_WIDTH = COLS * TILE;
const CANVAS_HEIGHT = ROWS * TILE + HUD_HEIGHT;

const PAC_SPEED_MS = 120;   // milliseconds per pac step (lower = faster)
const GHOST_BASE_DELAY_MS = 400; // base ghost move delay (will shrink by level)
const FRIGHTENED_DURATION_MS = 7000; // frightened mode duration
const EAT_GHOST_SCORE = [200, 400, 800, 1600]; // successive ghost-eat scores in one frightened window

// sprite sheet config (expected)
const PAC_SPRITE_SIZE = 32;      // px per frame in pacman sprite sheet (width/height)
const GHOST_SPRITE_SIZE = 32;    // px per frame in ghosts sprite sheet
const PAC_FRAMES = 4;            // frames per direction for pacman in sprite sheet (0..3)
const GHOST_FRAMES = 2;          // frames for ghost body animation

// assets paths (update if needed)
const ASSET_PAC = 'assets/pacman.png';
const ASSET_GHOSTS = 'assets/ghosts.png';
const ASSET_FRIGHTENED = 'assets/frightened.png';
const ASSET_DOTS = 'assets/dots.png';

// --------------------------- DOM ---------------------------
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

canvas.width = CANVAS_WIDTH;
canvas.height = CANVAS_HEIGHT;

const scoreEl = document.getElementById('score') || createHudEl('score');
const levelEl = document.getElementById('level') || createHudEl('level');
const livesEl = document.getElementById('lives') || createHudEl('lives');
const restartBtn = document.getElementById('restartBtn') || createButton('restartBtn','Restart');
const leaderboardEl = document.getElementById('leaderboard') || createHudEl('leaderboard');
const clearLbBtn = document.getElementById('clearLeaderboard') || createButton('clearLeaderboard','Clear');

const popup = document.getElementById('usernamePopup');
const finalScoreEl = document.getElementById('finalScore');
const usernameInput = document.getElementById('usernameInput');
const saveScoreBtn = document.getElementById('saveScore');
const closePopupBtn = document.getElementById('closePopup');

// helpers to ensure selectors exist in case HTML slightly differs
function createHudEl(id){
  const el = document.createElement('div'); el.id = id; document.body.appendChild(el); return el;
}
function createButton(id, text){
  const b = document.createElement('button'); b.id = id; b.textContent = text; document.body.appendChild(b); return b;
}

// --------------------------- ASSET LOADING ---------------------------
let imgPac = new Image();
let imgGhosts = new Image();
let imgFright = new Image();
let imgDots = new Image();
let assetsLoaded = { pac:false, ghosts:false, fright:false, dots:false };

imgPac.onload = ()=>{ assetsLoaded.pac = true; };
imgGhosts.onload = ()=>{ assetsLoaded.ghosts = true; };
imgFright.onload = ()=>{ assetsLoaded.fright = true; };
imgDots.onload = ()=>{ assetsLoaded.dots = true; };

imgPac.onerror = ()=>{ assetsLoaded.pac = false; };
imgGhosts.onerror = ()=>{ assetsLoaded.ghosts = false; };
imgFright.onerror = ()=>{ assetsLoaded.fright = false; };
imgDots.onerror = ()=>{ assetsLoaded.dots = false; };

imgPac.src = ASSET_PAC;
imgGhosts.src = ASSET_GHOSTS;
imgFright.src = ASSET_FRIGHTENED;
imgDots.src = ASSET_DOTS;

// --------------------------- MAP / MAZE ---------------------------
// 0 = wall, 1 = dot, 2 = empty path, 3 = energizer
function buildBaseMap(){
  // create symmetric-ish maze programmatically for demo
  let map = Array.from({length: ROWS}, ()=>Array(COLS).fill(0));
  for(let r=1;r<ROWS-1;r++){
    for(let c=1;c<COLS-1;c++){
      map[r][c] = 1;
    }
  }
  function clearRect(r,c,h,w){
    for(let i=r;i<r+h;i++) for(let j=c;j<c+w;j++) if(i>0 && j>0 && i<ROWS-1 && j<COLS-1) map[i][j] = 2;
  }
  clearRect(1,1,2,COLS-2);
  clearRect(ROWS-3,1,2,COLS-2);
  for(let i=3;i<ROWS-3;i+=4){
    clearRect(i,3,2,6);
    clearRect(i,COLS-3-6,2,6);
  }
  clearRect(Math.floor(ROWS/2)-2, Math.floor(COLS/2)-3,4,6);
  map[3][3] = 3; map[3][COLS-4] = 3; map[ROWS-4][3] = 3; map[ROWS-4][COLS-4] = 3;
  for(let r=0;r<ROWS;r++){
    for(let c=0;c<COLS;c++){
      if(r===0||c===0||r===ROWS-1||c===COLS-1) map[r][c] = 0;
      if((Math.abs(r-Math.floor(ROWS/2))<2) && (Math.abs(c-Math.floor(COLS/2))<4)) map[r][c] = 0;
    }
  }
  for(let i=2;i<ROWS-2;i++){
    map[i][Math.floor(COLS/4)] = 2;
    map[i][Math.floor(3*COLS/4)] = 2;
  }
  return map;
}

const baseMap = buildBaseMap();
let map = []; // current map copy
let totalDots = 0;

// --------------------------- GAME STATE ---------------------------
let pac, ghosts, score, level, lives, gameOver;
let animId = null;
let lastPacStep = 0;

// ghost states:
// each ghost: {type:'blinky'|'pinky'|'inky'|'clyde', r,c, state:'scatter'|'chase'|'frightened'|'eaten', lastMoveTime, frame, respawnTimer}
const GHOST_TYPES = ['blinky','pinky','inky','clyde'];

// --------------------------- INITIALIZE / RESET ---------------------------
function resetGame(){
  map = baseMap.map(r=>r.slice());
  score = 0; level = 1; lives = 3; gameOver = false;
  // pac start near bottom middle
  pac = {
    r: ROWS-3,
    c: Math.floor(COLS/2),
    dir: {r:0,c:0},
    nextDir: {r:0,c:0},
    facing: 'right'
  };
  ghosts = [
    {type:'blinky', r: Math.floor(ROWS/2)-1, c: Math.floor(COLS/2)-1, state:'scatter', lastMove:0, frame:0, eaten:false, frightenedUntil:0},
    {type:'pinky',  r: Math.floor(ROWS/2)-1, c: Math.floor(COLS/2)+1, state:'scatter', lastMove:0, frame:0, eaten:false, frightenedUntil:0},
    {type:'inky',   r: Math.floor(ROWS/2)+1, c: Math.floor(COLS/2)-1, state:'scatter', lastMove:0, frame:0, eaten:false, frightenedUntil:0},
    {type:'clyde',  r: Math.floor(ROWS/2)+1, c: Math.floor(COLS/2)+1, state:'scatter', lastMove:0, frame:0, eaten:false, frightenedUntil:0},
  ];
  totalDots = map.flat().filter(x=>x===1||x===3).length;
  updateHUD();
  updateLeaderboard();
  lastPacStep = performance.now();
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(gameLoop);
}

// --------------------------- HUD / LEADERBOARD ---------------------------
function updateHUD(){
  scoreEl.textContent = score;
  levelEl.textContent = level;
  livesEl.textContent = lives;
}

function getLeaderboard(){
  return JSON.parse(localStorage.getItem('pac_leaderboard') || '[]');
}
function saveLeaderboardEntry(name, scoreVal, levelVal){
  let lb = getLeaderboard();
  lb.push({name:name, score:scoreVal, level:levelVal, time: Date.now()});
  lb.sort((a,b)=>b.score - a.score);
  localStorage.setItem('pac_leaderboard', JSON.stringify(lb.slice(0,20)));
  updateLeaderboard();
}
function updateLeaderboard(){
  let lb = getLeaderboard();
  leaderboardEl.innerHTML = '';
  if(lb.length === 0){
    let li = document.createElement('li'); li.textContent = 'No scores yet'; li.style.opacity = '.6'; leaderboardEl.appendChild(li);
  } else {
    lb.slice(0,10).forEach(item=>{
      let li = document.createElement('li');
      li.textContent = `${item.name} — ${item.score} (L${item.level})`;
      leaderboardEl.appendChild(li);
    });
  }
}

// --------------------------- INPUT ---------------------------
const keyMap = {
  ArrowUp:    {r:-1,c:0},
  ArrowDown:  {r:1,c:0},
  ArrowLeft:  {r:0,c:-1},
  ArrowRight: {r:0,c:1},
  w: {r:-1,c:0}, s:{r:1,c:0}, a:{r:0,c:-1}, d:{r:0,c:1}
};
document.addEventListener('keydown', (e)=>{
  const dir = keyMap[e.key];
  if(dir){
    pac.nextDir = dir;
    e.preventDefault();
  }
  if(e.key === ' ' && gameOver){
    restartGame();
  }
});

// --------------------------- UTILS ---------------------------
function canMove(r,c){
  if(r < 0 || c < 0 || r >= ROWS || c >= COLS) return false;
  return map[r][c] !== 0;
}
function distManhattan(a,b){ return Math.abs(a.r-b.r) + Math.abs(a.c-b.c); }
function euclideanDist(a,b){ return Math.hypot(a.r-b.r, a.c-b.c); }

function shuffle(arr){
  for(let i=arr.length-1;i>0;i--){
    const j = Math.floor(Math.random()*(i+1));
    [arr[i],arr[j]] = [arr[j],arr[i]];
  }
}

// BFS pathfinding to target tile, returns first step delta {r,c} or null
function findNextStepBFS(startR,startC,targetR,targetC){
  if(startR===targetR && startC===targetC) return null;
  const q = [];
  const parent = Array.from({length:ROWS}, ()=>Array(COLS).fill(null));
  const visited = Array.from({length:ROWS}, ()=>Array(COLS).fill(false));
  q.push({r:startR,c:startC});
  visited[startR][startC] = true;
  const dirs = [{r:-1,c:0},{r:1,c:0},{r:0,c:-1},{r:0,c:1}];
  while(q.length){
    const cur = q.shift();
    if(cur.r === targetR && cur.c === targetC) break;
    for(const d of dirs){
      const nr = cur.r + d.r, nc = cur.c + d.c;
      if(nr<0||nc<0||nr>=ROWS||nc>=COLS) continue;
      if(visited[nr][nc]) continue;
      if(!canMove(nr,nc)) continue;
      visited[nr][nc] = true;
      parent[nr][nc] = cur;
      q.push({r:nr,c:nc});
    }
  }
  if(!visited[targetR][targetC]) return null;
  // backtrack to find first step
  let cur = {r:targetR,c:targetC};
  while(parent[cur.r][cur.c] && !(parent[cur.r][cur.c].r === startR && parent[cur.r][cur.c].c === startC)){
    cur = parent[cur.r][cur.c];
  }
  return {r: cur.r - startR, c: cur.c - startC};
}

// --------------------------- GHOST AI TARGETS ---------------------------
function getPacForwardTile(aheadCount = 4){
  let tr = pac.r + pac.dir.r * aheadCount;
  let tc = pac.c + pac.dir.c * aheadCount;
  if(tr < 0 || tc < 0 || tr >= ROWS || tc >= COLS || map[tr][tc] === 0){
    // fallback gradually reduce aheadCount to 0
    for(let k = aheadCount-1; k >= 0; k--){
      tr = pac.r + pac.dir.r * k; tc = pac.c + pac.dir.c * k;
      if(tr>=0 && tc>=0 && tr<ROWS && tc<COLS && map[tr][tc] !== 0) return {r:tr,c:tc};
    }
    return {r: pac.r, c: pac.c};
  }
  return {r:tr, c:tc};
}

function getGhostTarget(ghost, blinky){
  if(ghost.state === 'eaten') {
    // go back to home spawn (center)
    return {r: Math.floor(ROWS/2), c: Math.floor(COLS/2)};
  }
  if(ghost.state === 'frightened') {
    // frightened: target random tile
    return {r: Math.floor(Math.random()*ROWS), c: Math.floor(Math.random()*COLS)};
  }
  switch(ghost.type){
    case 'blinky':
      return {r: pac.r, c: pac.c};
    case 'pinky':
      // 4 tiles ahead of pac
      return getPacForwardTile(4);
    case 'inky':
      // Original: vector from blinky to tile two ahead of pac, doubled.
      // get pac two ahead:
      let twoAhead = getPacForwardTile(2);
      const vx = twoAhead.r - blinky.r;
      const vy = twoAhead.c - blinky.c;
      let targetR = blinky.r + vx*2;
      let targetC = blinky.c + vy*2;
      // clamp to map and avoid walls fallback to pac
      if(targetR < 0 || targetC < 0 || targetR >= ROWS || targetC >= COLS || map[targetR][targetC] === 0){
        return {r: pac.r, c: pac.c};
      }
      return {r: targetR, c: targetC};
    case 'clyde':
      // if far (>8) chase pac else scatter to bottom-left
      const d = euclideanDist({r:ghost.r,c:ghost.c},{r:pac.r,c:pac.c});
      if(d > 8) return {r: pac.r, c: pac.c};
      return {r: ROWS-2, c: 1}; // scatter bottom-left
    default:
      return {r: pac.r, c: pac.c};
  }
}

// --------------------------- MOVEMENT LOGIC ---------------------------
function stepPac(){
  // try apply nextDir if possible
  const nd = pac.nextDir;
  if((nd.r !== 0 || nd.c !== 0) && canMove(pac.r + nd.r, pac.c + nd.c)){
    pac.dir = {r: nd.r, c: nd.c};
  }
  const nr = pac.r + pac.dir.r, nc = pac.c + pac.dir.c;
  if(canMove(nr,nc)){
    pac.r = nr; pac.c = nc;
    // facing for sprite
    if(pac.dir.c === 1) pac.facing = 'right';
    else if(pac.dir.c === -1) pac.facing = 'left';
    else if(pac.dir.r === -1) pac.facing = 'up';
    else if(pac.dir.r === 1) pac.facing = 'down';

    // collect pellets
    const cell = map[pac.r][pac.c];
    if(cell === 1){
      map[pac.r][pac.c] = 2;
      score += 10;
      totalDots--;
    } else if(cell === 3){
      map[pac.r][pac.c] = 2;
      score += 50;
      totalDots--;
      // trigger frightened mode
      triggerFrightened();
    }
    updateHUD();
    if(totalDots <= 0){
      // level up
      levelUp();
    }
  } else {
    // blocked -> no movement
    pac.dir = {r:0,c:0};
  }
}

function levelUp(){
  level++;
  map = baseMap.map(r=>r.slice());
  totalDots = map.flat().filter(x=>x===1||x===3).length;
  // reposition player & ghosts
  pac.r = ROWS-3; pac.c = Math.floor(COLS/2); pac.dir = {r:0,c:0}; pac.nextDir = {r:0,c:0};
  ghosts.forEach((g,i)=>{
    g.r = Math.floor(ROWS/2) + (i<2 ? -1 : 1);
    g.c = Math.floor(COLS/2) + (i%2 ? 1 : -1);
    g.state = 'scatter';
    g.eaten = false;
    g.frightenedUntil = 0;
  });
  updateHUD();
}

// ghost movement each step chooses next tile based on BFS target or random fallback
function stepGhosts(now){
  const blinky = ghosts.find(g => g.type === 'blinky');
  for(const g of ghosts){
    if(g.eaten){
      // eaten ghosts move faster to home
    }
    const delay = Math.max(GHOST_BASE_DELAY_MS - (level-1)*30, 120);
    if(!g.lastMove) g.lastMove = 0;
    if(now - g.lastMove < delay) continue;
    g.lastMove = now;

    // if frightened and timer expired -> revert
    if(g.state === 'frightened' && now > g.frightenedUntil){
      g.state = 'chase';
    }

    // if eaten and reached home -> revive
    if(g.eaten && (g.r === Math.floor(ROWS/2) && g.c === Math.floor(COLS/2))){
      g.eaten = false;
      g.state = 'scatter';
    }

    // compute target
    const target = getGhostTarget(g, blinky);
    // BFS for next step
    const next = findNextStepBFS(g.r, g.c, target.r, target.c);
    if(next){
      const nr = g.r + next.r;
      const nc = g.c + next.c;
      if(canMove(nr,nc)){
        g.r = nr; g.c = nc;
      }
    } else {
      // fallback random
      const dirs = [{r:-1,c:0},{r:1,c:0},{r:0,c:-1},{r:0,c:1}];
      shuffle(dirs);
      for(const d of dirs){
        if(canMove(g.r + d.r, g.c + d.c)){
          g.r += d.r; g.c += d.c; break;
        }
      }
    }
  }
}

// --------------------------- FRIGHTENED MODE ---------------------------
let ghostEatCounter = 0; // counts sequential ghost-eat in single frightened window

function triggerFrightened(){
  const now = performance.now();
  ghostEatCounter = 0;
  for(const g of ghosts){
    if(!g.eaten){
      g.state = 'frightened';
      g.frightenedUntil = now + FRIGHTENED_DURATION_MS;
    }
  }
}

// when pac meets ghost, handle states
function checkGhostCollisions(){
  for(const g of ghosts){
    if(g.r === pac.r && g.c === pac.c){
      if(g.state === 'frightened' && !g.eaten){
        // eat ghost
        g.eaten = true;
        g.state = 'eaten';
        // score depends on sequence
        const points = EAT_GHOST_SCORE[Math.min(ghostEatCounter, EAT_GHOST_SCORE.length-1)];
        score += points;
        ghostEatCounter++;
        updateHUD();
        // ghost will path back to home and revive
      } else if(!g.eaten && g.state !== 'frightened'){
        // pac dies
        lives--;
        updateHUD();
        if(lives <= 0){
          endGame();
        } else {
          // reset positions but keep map & score
          pac.r = ROWS-3; pac.c = Math.floor(COLS/2); pac.dir = {r:0,c:0}; pac.nextDir = {r:0,c:0};
          ghosts.forEach((gg,i)=>{
            gg.r = Math.floor(ROWS/2) + (i<2 ? -1 : 1);
            gg.c = Math.floor(COLS/2) + (i%2 ? 1 : -1);
            gg.state = 'scatter';
            gg.eaten = false;
            gg.frightenedUntil = 0;
          });
        }
      }
    }
  }
}

// --------------------------- DRAWING ---------------------------
function draw(){
  // clear
  ctx.fillStyle = '#000000';
  ctx.fillRect(0,0,canvas.width,canvas.height);

  // draw map
  for(let r=0;r<ROWS;r++){
    for(let c=0;c<COLS;c++){
      const x = c*TILE, y = r*TILE;
      if(map[r][c] === 0){
        // wall
        ctx.fillStyle = '#0b3b47';
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = '#06364a';
        ctx.fillRect(x+2, y+2, TILE-4, TILE-4);
      } else {
        // floor
        ctx.fillStyle = '#000';
        ctx.fillRect(x,y,TILE,TILE);
      }
      if(map[r][c] === 1){
        // pellet
        if(assetsLoaded.dots){
          // drawing sprite optional - simple circle fallback
          ctx.fillStyle = '#ffd';
          ctx.beginPath(); ctx.arc(x + TILE/2, y + TILE/2, 2, 0, Math.PI*2); ctx.fill();
        } else {
          ctx.fillStyle = '#ffd';
          ctx.beginPath(); ctx.arc(x + TILE/2, y + TILE/2, 2, 0, Math.PI*2); ctx.fill();
        }
      } else if(map[r][c] === 3){
        // energizer
        ctx.fillStyle = '#ffd';
        ctx.beginPath(); ctx.arc(x + TILE/2, y + TILE/2, 6,0,Math.PI*2); ctx.fill();
      }
    }
  }

  // draw pac (try using sprite sheet, else circle)
  const pacPx = pac.c*TILE + TILE/2;
  const pacPy = pac.r*TILE + TILE/2;
  if(assetsLoaded.pac){
    // determine frame index based on facing and mouth animation
    const now = performance.now();
    const frameTick = Math.floor(now / 80) % PAC_FRAMES;
    let dirIdx = 0; // 0:right,1:left,2:up,3:down
    if(pac.facing === 'right') dirIdx = 0;
    else if(pac.facing === 'left') dirIdx = 1;
    else if(pac.facing === 'up') dirIdx = 2;
    else if(pac.facing === 'down') dirIdx = 3;
    // draw with drawImage cropping: assume pacman.png layout: rows=directions (right,left,up,down), columns=frames
    ctx.drawImage(imgPac, frameTick*PAC_SPRITE_SIZE, dirIdx*PAC_SPRITE_SIZE, PAC_SPRITE_SIZE, PAC_SPRITE_SIZE,
                  pacPx - PAC_SPRITE_SIZE/2, pacPy - PAC_SPRITE_SIZE/2, PAC_SPRITE_SIZE, PAC_SPRITE_SIZE);
  } else {
    // fallback circle with mouth
    ctx.fillStyle = '#ffd700';
    ctx.beginPath();
    let mouth = 0.25 + 0.25*Math.abs(Math.sin(performance.now()/120));
    let angle = 0;
    if(pac.facing === 'up') angle = -Math.PI/2;
    if(pac.facing === 'down') angle = Math.PI/2;
    if(pac.facing === 'left') angle = Math.PI;
    ctx.moveTo(pacPx, pacPy);
    ctx.arc(pacPx, pacPy, TILE/2 - 1, angle + mouth*Math.PI, angle - mouth*Math.PI, false);
    ctx.closePath();
    ctx.fill();
  }

  // draw ghosts
  for(const g of ghosts){
    const gx = g.c*TILE + TILE/2;
    const gy = g.r*TILE + TILE/2;
    if(assetsLoaded.ghosts && g.state !== 'frightened' && !g.eaten){
      // ghost sheet: assume each color in row order matching GHOST_TYPES and frames across columns
      const rowIdx = GHOST_TYPES.indexOf(g.type);
      const colIdx = Math.floor((performance.now()/200) % GHOST_FRAMES);
      ctx.drawImage(imgGhosts, colIdx*GHOST_SPRITE_SIZE, rowIdx*GHOST_SPRITE_SIZE, GHOST_SPRITE_SIZE, GHOST_SPRITE_SIZE,
                    gx - GHOST_SPRITE_SIZE/2, gy - GHOST_SPRITE_SIZE/2, GHOST_SPRITE_SIZE, GHOST_SPRITE_SIZE);
    } else if(assetsLoaded.fright && g.state === 'frightened' && !g.eaten){
      // frightened sprite animate
      const colIdx = Math.floor((performance.now()/200) % 2);
      ctx.drawImage(imgFright, colIdx*GHOST_SPRITE_SIZE, 0, GHOST_SPRITE_SIZE, GHOST_SPRITE_SIZE,
                    gx - GHOST_SPRITE_SIZE/2, gy - GHOST_SPRITE_SIZE/2, GHOST_SPRITE_SIZE, GHOST_SPRITE_SIZE);
    } else if(g.eaten){
      // eaten: draw eyes (simple)
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(gx-6, gy-4, 3, 0, Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.arc(gx+6, gy-4, 3, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.arc(gx-6, gy-4, 1.5, 0, Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.arc(gx+6, gy-4, 1.5, 0, Math.PI*2); ctx.fill();
    } else {
      // fallback draw circle body with color
      ctx.fillStyle = (g.state === 'frightened') ? '#4aa3ff' : (g.type === 'blinky' ? '#ff0000' : g.type === 'pinky' ? '#ffb8ff' : g.type === 'inky' ? '#00ffff' : '#ffb852');
      ctx.beginPath(); ctx.arc(gx, gy-2, TILE/2-2, Math.PI, 0); ctx.fill();
      ctx.fillRect(gx - (TILE/2-2), gy-2, TILE-4, TILE/2 + 2);
      // eyes
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(gx-6, gy-6, 3, 0, Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.arc(gx+6, gy-6, 3, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(gx-6, gy-6, 1.2, 0, Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.arc(gx+6, gy-6, 1.2, 0, Math.PI*2); ctx.fill();
    }
  }

  // bottom HUD area
  ctx.fillStyle = '#000';
  ctx.fillRect(0, ROWS*TILE, canvas.width, HUD_HEIGHT);
  ctx.fillStyle = '#fff';
  ctx.font = '12px monospace';
  ctx.fillText(`Score: ${score}  Level: ${level}  Lives: ${lives}`, 6, ROWS*TILE + 16);
}

// --------------------------- GAME LOOP ---------------------------
function gameLoop(now){
  if(gameOver) return;
  // Pac move timer
  if(!lastPacStep) lastPacStep = now;
  if(now - lastPacStep >= Math.max(PAC_SPEED_MS - (level-1)*8, 60)){
    stepPac();
    lastPacStep = now;
  }
  // ghost movement
  stepGhosts(now);
  // collisions
  checkGhostCollisions();
  // draw
  draw();
  animId = requestAnimationFrame(gameLoop);
}

// --------------------------- COLLISIONS / GAME OVER ---------------------------
function endGame(){
  gameOver = true;
  cancelAnimationFrame(animId);
  if(finalScoreEl) finalScoreEl.textContent = score;
  if(popup) popup.style.display = 'flex';
}

function restartGame(){
  if(popup) popup.style.display = 'none';
  resetGame();
}

// --------------------------- EVENT LISTENERS FOR LEADERBOARD / UI ---------------------------
if(restartBtn) restartBtn.addEventListener('click', ()=> restartGame());
if(clearLbBtn) clearLbBtn.addEventListener('click', ()=>{
  if(confirm('Clear leaderboard?')){ localStorage.removeItem('pac_leaderboard'); updateLeaderboard(); }
});
if(saveScoreBtn) saveScoreBtn.addEventListener('click', ()=>{
  const name = (usernameInput.value || 'Player').trim().slice(0,12);
  saveLeaderboardEntry(name, score, level);
  usernameInput.value = '';
  if(popup) popup.style.display = 'none';
  restartGame();
});
if(closePopupBtn) closePopupBtn.addEventListener('click', ()=>{
  if(popup) popup.style.display = 'none';
  restartGame();
});

// --------------------------- START ---------------------------
resetGame();
updateLeaderboard();

// --------------------------- NOTES ---------------------------
/*
  Implementation notes & assumptions:
  - Sprites: This script expects specific sprite sheet layouts:
      pacman.png: rows = directions [right, left, up, down], columns = frames (PAC_FRAMES)
      ghosts.png: rows = ghost types in order [blinky, pinky, inky, clyde], columns = frames (GHOST_FRAMES)
      frightened.png: columns = 2 frames for frightened animation
    If your PNGs use different layout, you can either modify PAC_SPRITE_SIZE/GHOST_SPRITE_SIZE and drawing logic
    or replace drawImage calls with your own cropping indexes.

  - Pathfinding: BFS is used for ghost pathing to target tile each ghost computes per move.
    This is not the most optimized but fine for this grid size. Ghost move delay shrinks with level.

  - Inky calculation: approximated by vector from Blinky -> tile 2 ahead of Pac, doubled as a target.
    This mimics the original behaviour sufficiently for gameplay.

  - Frightened mode: when Pac collects an energizer (map cell 3) frightened mode triggers for FRIGHTENED_DURATION_MS.
    Ghosts become 'frightened' and can be eaten. Eaten ghost becomes 'eaten' state and returns to home to respawn.

  - Leaderboard uses localStorage key 'pac_leaderboard'.

  - If sprite images are not present, the script draws fallback shapes (circles / rectangles) so the game still functions.

  - You can tweak constants at top (TILE, speeds, durations, etc.) for difficulty tuning.

  Deploy: upload `index.html`, `style.css`, `script.js` and `assets/` with sprites to GitHub repo and enable Pages.
*/

