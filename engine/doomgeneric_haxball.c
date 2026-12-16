// doomgeneric port for the Haxball DOOM plugin (WebAssembly, virtual clock).
#include "doomkeys.h"
#include "doomgeneric.h"
#include "doomstat.h"
#include "d_player.h"
#include "d_items.h"
#include "m_menu.h"
#include "am_map.h"
#include <stdint.h>

#define KEYQUEUE_SIZE 64
static unsigned short keyQueue[KEYQUEUE_SIZE];
static unsigned int kw = 0, kr = 0;
static uint32_t vclock = 0;
static int frameReady = 0;

void DG_Init() {}
void DG_DrawFrame() { frameReady = 1; }
void DG_SleepMs(uint32_t ms) { vclock += ms; }
uint32_t DG_GetTicksMs() { return vclock; }
void DG_SetWindowTitle(const char *t) { (void)t; }

int DG_GetKey(int *pressed, unsigned char *key) {
  if (kr == kw) return 0;
  unsigned short d = keyQueue[kr];
  kr = (kr + 1) % KEYQUEUE_SIZE;
  *pressed = d >> 8;
  *key = d & 0xFF;
  return 1;
}

// ---- exports used from JavaScript ----
__attribute__((export_name("hx_key")))
void hx_key(int pressed, int key) {
  keyQueue[kw] = (unsigned short)(((pressed ? 1 : 0) << 8) | (key & 0xFF));
  kw = (kw + 1) % KEYQUEUE_SIZE;
}

// Moves the virtual clock forward to absMs (never backwards) and runs one engine frame.
// Returns 1 if a new frame was drawn.
__attribute__((export_name("hx_tick")))
int hx_tick(int absMs) {
  if ((uint32_t)absMs > vclock) vclock = (uint32_t)absMs;
  frameReady = 0;
  doomgeneric_Tick();
  return frameReady;
}

__attribute__((export_name("hx_clock")))
uint32_t hx_clock(void) { return vclock; }

__attribute__((export_name("hx_screen")))
uint32_t *hx_screen(void) { return DG_ScreenBuffer; }

__attribute__((export_name("hx_status")))
int hx_status(int what) {
  player_t *p = &players[consoleplayer];
  switch (what) {
    case 0: return p->health;
    case 1: return p->armorpoints;
    case 2: {
      ammotype_t a = weaponinfo[p->readyweapon].ammo;
      return a == am_noammo ? -1 : p->ammo[a];
    }
    case 3: return gamestate;          // 0 level, 1 intermission, 2 finale, 3 demo
    case 4: return p->playerstate;     // 0 live, 1 dead, 2 reborn
    case 5: return gameepisode * 100 + gamemap;
    case 6: return menuactive;
    case 7: return p->damagecount;
    case 8: return p->bonuscount;
    case 9: {
      ammotype_t a = weaponinfo[p->readyweapon].ammo;
      return a == am_noammo ? -1 : p->maxammo[a];
    }
    case 10: return automapactive;
  }
  return 0;
}

static char *argvBuf[16];
__attribute__((export_name("hx_start")))
void hx_start(int argc, char **argv) {
  for (int i = 0; i < argc && i < 16; i++) argvBuf[i] = argv[i];
  doomgeneric_Create(argc, argvBuf);
}

__attribute__((export_name("hx_malloc")))
void *hx_malloc(int n) { return malloc(n); }


