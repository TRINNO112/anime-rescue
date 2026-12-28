import { atlases, drawAtlasCentered, drawAtlasFrame } from './atlasLoader';
import { CHARACTERS, ENEMY_DEFS, STAGES, VIEW_H, WORLD_GROUND_Y } from './levelsConfig';
import { EnvironmentRenderer } from './environmentRenderer';
import { ParticleEngine } from './particleEngine';
import { drawCompanions, resolveSupportSurface, updateCompanions } from './companionRenderer';
import { drawRescueCutscene, isInsideCutsceneDismiss } from './cutsceneRenderer';
import { synth } from './soundSynth';

const STEP = 1 / 60;
const MAX_HP = 5;
const SPECIAL_COOLDOWN_FRAMES = 270; // 4.5s at 60Hz
const _akariFloor = { x: 0, feetY: WORLD_GROUND_Y, onSameLevel: true };

export function createGameEngine({
  canvas,
  stageIndex,
  initialRescuedIds,
  initialScore,
  startAtCheckpoint = false,
  startAtBoss = false,
  bossHpOverride = null,
  keysRef,
  onHudUpdate,
  onStageClear,
  onGameOver,
  onVictory,
}) {
  const ctx = canvas.getContext('2d');
  const stage = STAGES[stageIndex] || STAGES[0];
  const envRenderer = new EnvironmentRenderer(VIEW_H);
  const particles = new ParticleEngine();

  let viewW = 1000;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let renderNow = () => {};
  let endTimer = null;
  let orientTimer = null;

  const resizeCanvas = () => {
    const parent = canvas.parentElement || document.documentElement;
    const rect = parent.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const aspect = Math.max(1.36, Math.min(2.38, rect.width / rect.height));
    const nextViewW = Math.round(VIEW_H * aspect);
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(nextViewW * nextDpr);
    const targetH = Math.round(VIEW_H * nextDpr);
    viewW = nextViewW;
    dpr = nextDpr;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderNow();
  };
  resizeCanvas();

  // Game world state
  const rescuedSet = new Set(initialRescuedIds || []);
  let activeRescues = [];
  let rescuedIdsCsv = '';
  const rebuildRescuesCache = () => {
    activeRescues = CHARACTERS.filter((c) => !c.isHero && rescuedSet.has(c.id));
    rescuedIdsCsv = activeRescues.map((c) => c.id).join(',');
  };
  rebuildRescuesCache();

  const spawnX = startAtBoss && stage.boss
    ? Math.max(90, stage.boss.triggerX + 120)
    : startAtCheckpoint && stage.checkpoint
      ? stage.checkpoint.x
      : 90;
  const spawnY = WORLD_GROUND_Y - 48;

  const player = {
    x: spawnX,
    y: spawnY,
    vx: 0,
    vy: 0,
    width: 30,
    height: 48,
    hp: MAX_HP,
    isGrounded: true,
    facingLeft: false,
    doubleJumpsUsed: 0,
    jumpCooldown: 0,
    attackCooldown: 0,
    attackAnimFrames: 0,
    specialCooldown: 0,
    shieldTimer: 0,
    invulnFrames: 0,
    poseMode: null,
    poseTimer: 0,
    poseStartFrame: 0,
    coyoteFrames: 0,
    lastSafeX: spawnX,
    lastSafeY: spawnY,
    _compPos: null,
  };

  let jumpWasDown = false;
  let score = initialScore || 0;
  let combo = 0;
  let comboTimer = 0;
  let gemsCollected = 0;
  const stageGemsTotal = stage.gems.length;
  const checkpoint = { ...stage.checkpoint, activated: startAtCheckpoint };
  let paused = false;
  let ended = false;
  let frames = 0;
  let cameraX = Math.max(0, Math.min(spawnX - viewW * 0.32, Math.max(0, stage.length - viewW)));

  const cages = stage.cage
    ? [{ ...stage.cage, rescued: rescuedSet.has(stage.cage.charId) }]
    : [];

  const gems = stage.gems.map((g, i) => ({ ...g, id: i, collected: false }));
  const potions = stage.potions.map((p, i) => ({ ...p, id: i, collected: false }));
  const enemies = stage.enemies.map((e, i) => {
    const def = ENEMY_DEFS[e.type];
    return {
      ...def,
      id: i,
      type: e.type,
      x: e.x,
      y: e.y,
      baseX: e.x,
      baseY: e.y,
      range: e.range || 120,
      dir: i % 2 === 0 ? 1 : -1,
      vy: 0,
      hp: def.hp,
      maxHp: def.hp,
      onGround: false,
      hitFlash: 0,
      shootTimer: 90 + ((i * 35) % 80),
      hopTimer: 50 + ((i * 25) % 40),
      phaseAlpha: 1,
    };
  });

  const initialBossHp =
    typeof bossHpOverride === 'number' && bossHpOverride >= 1
      ? Math.min(stage.boss.hp, Math.round(bossHpOverride))
      : stage.boss.hp;
  const boss = {
    ...stage.boss,
    health: initialBossHp,
    maxHealth: stage.boss.hp,
    dir: -1,
    active: false,
    defeated: false,
    attackTimer: 65,
    attackAnimTimer: 0,
    hitFlash: 0,
    phase: 1,
    dragon: null,
  };

  // Pre-seed companion formation on stage start so nobody overlaps/pops on frame 0
  updateCompanions(activeRescues, player, stage.platforms);

  const projectiles = [];
  const cutscene = { active: false, char: null };

  let lastHudSig = '';
  const pushHud = (force = false) => {
    const sig = `${player.hp}|${score}|${combo}|${Math.ceil(comboTimer / 6)}|${gemsCollected}|${Math.ceil(player.specialCooldown / 15)}|${player.shieldTimer > 0}|${rescuedIdsCsv}|${checkpoint.activated}|${boss.active && !boss.defeated ? boss.health : -1}`;
    if (!force && sig === lastHudSig) return;
    lastHudSig = sig;
    onHudUpdate({
      hp: player.hp,
      maxHp: MAX_HP,
      score,
      combo,
      comboPct: comboTimer / 180,
      gemsCollected,
      gemsTotal: stageGemsTotal,
      specialReadyPct: 1 - player.specialCooldown / SPECIAL_COOLDOWN_FRAMES,
      shieldActive: player.shieldTimer > 0,
      rescuedList: activeRescues,
      checkpointReached: checkpoint.activated,
      stageName: stage.name,
      stageIndex: stage.index,
      boss: boss.active && !boss.defeated ? { name: boss.name, hp: boss.health, maxHp: boss.maxHealth } : null,
    });
  };
  pushHud(true);

  const awardScore = (basePts, x, y, color = '#ffd13b', prefix = '') => {
    combo = Math.min(8, combo + 1);
    comboTimer = 180;
    const mult = combo >= 2 ? combo : 1;
    const gained = basePts * mult;
    score += gained;
    const label = prefix || (mult > 1 ? `+${gained} x${mult}!` : `+${gained}`);
    particles.addFloatingText(x, y, label, mult >= 3 ? '#ff3b6b' : color, mult >= 3 ? 16 : 13);
  };

  const damagePlayer = (knockX = 0, ignoreShield = false) => {
    if (ended) return;
    if (!ignoreShield && player.invulnFrames > 0) return;
    if (!ignoreShield && player.shieldTimer > 0) {
      player.shieldTimer = Math.max(0, player.shieldTimer - 90);
      player.invulnFrames = 38;
      synth.playSfx('gem');
      particles.addFxAnim('energy_field', player.x + player.width / 2, player.y + player.height / 2, 50, 18);
      particles.addFloatingText(player.x + player.width / 2, player.y - 24, 'BLOCKED!', '#7dd3fc', 13);
      pushHud(true);
      return;
    }

    player.hp = Math.max(0, player.hp - 1);
    player.invulnFrames = 62;
    player.poseMode = 'hurt';
    player.poseTimer = 28;
    player.poseStartFrame = frames;
    if (knockX !== null) {
      player.vx = knockX || (player.facingLeft ? 4.2 : -4.2);
      player.vy = -4.8;
    }
    combo = 0;
    comboTimer = 0;
    synth.playSfx('hit');
    particles.triggerShake(14, 9);
    particles.addExplosion(player.x + player.width / 2, player.y + player.height / 2, '#ef4444', 14);
    pushHud(true);

    if (player.hp <= 0) {
      ended = true;
      if (endTimer) clearTimeout(endTimer);
      endTimer = setTimeout(() => {
        onGameOver({ score, checkpointReached: checkpoint.activated, rescuedIds: [...rescuedSet] });
      }, 420);
    }
  };

  const damageEnemy = (enemy, dmg = 1, color = '#ff4d6d') => {
    if (enemy.hp <= 0) return;
    enemy.hp -= dmg;
    enemy.hitFlash = 8;
    synth.playSfx('hit');
    particles.addExplosion(enemy.x + enemy.w / 2, enemy.y + enemy.h / 2, color, 8);
    if (enemy.hp <= 0) {
      particles.addFxAnim('enemy_death', enemy.x + enemy.w / 2, enemy.y + enemy.h / 2, 68, 22);
      particles.triggerShake(6, 4);
      awardScore(enemy.score, enemy.x + enemy.w / 2, enemy.y - 6, '#ffd13b');
    }
  };

  const damageBoss = (dmg = 1, color = '#ff3b6b') => {
    if (!boss.active || boss.defeated) return;
    boss.health = Math.max(0, boss.health - dmg);
    boss.hitFlash = 8;
    synth.playSfx('bossHit');
    particles.addExplosion(boss.x + boss.w / 2, boss.y + boss.h / 2, color, 10);

    // Final Boss enters Phase 2 at <= 50% HP and summons Fire Dragon!
    if (boss.isFinal && boss.phase === 1 && boss.health <= boss.maxHealth / 2 && boss.health > 0) {
      boss.phase = 2;
      boss.dragon = {
        x: boss.arenaMaxX + 40,
        y: 120,
        dir: -1,
        timer: 90,
        breathTimer: 0,
      };
      particles.triggerShake(24, 12);
      particles.addFloatingText(boss.x + boss.w / 2, boss.y - 16, 'DRAGON SUMMONED!', '#fdba74', 18);
    }

    if (boss.health <= 0 && !boss.defeated) {
      boss.defeated = true;
      boss.dragon = null;
      particles.triggerShake(30, 12);
      particles.addExplosion(boss.x + boss.w / 2, boss.y + boss.h / 2, '#ffd13b', 38, 1.3);
      particles.addConfettiBurst(boss.x + boss.w / 2, boss.y + boss.h / 2, 64);
      awardScore(
        boss.isFinal ? 5000 : 1500,
        boss.x + boss.w / 2,
        boss.y - 10,
        '#ffd13b',
        boss.isFinal ? 'VICTORY! +5000' : 'GUARDIAN DOWN!'
      );
      synth.playSfx('stageClear');

      if (boss.isFinal) {
        ended = true;
        player.vx = 0;
        player.vy = 0;
        player.attackAnimFrames = 0;
        player.invulnFrames = 0;
        player.shieldTimer = 0;
        player.poseMode = 'victory';
        player.poseStartFrame = frames;
        player.poseTimer = 360;
        projectiles.length = 0;
        if (endTimer) clearTimeout(endTimer);
        endTimer = setTimeout(() => {
          onVictory({ score, gemsCollected, rescuedIds: [...rescuedSet] });
        }, 1900);
      }
    }
    pushHud(true);
  };

  const unlockCage = (cage) => {
    cage.rescued = true;
    rescuedSet.add(cage.charId);
    rebuildRescuesCache();
    let charObj = null;
    for (let i = 0; i < CHARACTERS.length; i++) {
      if (CHARACTERS[i].id === cage.charId) {
        charObj = CHARACTERS[i];
        break;
      }
    }
    synth.playSfx('unlock');
    particles.triggerShake(18, 9);
    particles.addRescueEnergyBurst(cage.x + cage.w / 2, cage.y + cage.h / 2, charObj?.color || '#a855f7');
    particles.addStarBurst(cage.x + cage.w / 2, cage.y + cage.h / 2, charObj?.color || '#ffd13b', 22);
    player.hp = Math.min(MAX_HP, player.hp + 1);
    awardScore(500, cage.x + cage.w / 2, cage.y - 12, charObj?.color || '#ffd13b', `${charObj?.name || 'ALLY'} SAVED!`);
    cutscene.active = true;
    cutscene.char = charObj;
    pushHud(true);
  };

  const triggerSpecial = () => {
    if (ended || paused || cutscene.active || player.specialCooldown > 0) return;
    player.specialCooldown = SPECIAL_COOLDOWN_FRAMES;
    player.attackAnimFrames = 22;
    synth.playSfx('special');
    particles.triggerShake(10, 6);

    const cx = player.x + player.width / 2;
    const cy = player.y + player.height / 2;
    const dir = player.facingLeft ? -1 : 1;

    const hasYuta = rescuedSet.has('yuta');
    const hasMuichiro = rescuedSet.has('muichiro');
    const hasChuuya = rescuedSet.has('chuuya');
    const hasGiyu = rescuedSet.has('giyu');

    projectiles.push({
      x: cx + dir * 24,
      y: cy,
      vx: dir * (hasYuta ? 10.5 : 8.2),
      vy: 0,
      damage: hasYuta ? 4 : 2,
      radius: hasYuta ? 26 : 16,
      life: hasYuta ? 75 : 52,
      fromPlayer: true,
      pierce: hasYuta,
      color: hasYuta ? '#e0b1cb' : '#ff3b6b',
      fx: 'slash_h',
    });

    let calloutRow = 0;
    const popCallout = (label, color) => {
      particles.addFloatingText(cx, cy - 52 - calloutRow * 24, label, color, 13);
      calloutRow++;
    };

    if (hasMuichiro) {
      player.vy = Math.min(player.vy, -9.5);
      particles.addFxAnim('slash_c', cx, cy, 128, 22, true);
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (e.hp > 0 && Math.hypot(e.x + e.w / 2 - cx, e.y + e.h / 2 - cy) < 165) {
          damageEnemy(e, 2, '#8ecae6');
        }
      }
    }

    if (hasChuuya) {
      particles.addExplosion(cx, cy, '#fb8500', 18, 1.3);
      popCallout('GRAVITY CRUSH!', '#fdba74');
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (e.hp > 0 && Math.hypot(e.x + e.w / 2 - cx, e.y + e.h / 2 - cy) < 250) {
          damageEnemy(e, 3, '#fb8500');
        }
      }
      if (boss.active && !boss.defeated && Math.hypot(boss.x + boss.w / 2 - cx, boss.y + boss.h / 2 - cy) < 250) {
        damageBoss(3, '#fb8500');
      }
    }

    if (hasGiyu) {
      player.shieldTimer = 240;
      synth.playGiyuSlash();
      particles.addFxAnim('energy_field', cx, cy, 56, 26);
      popCallout('DEAD CALM!', '#7dd3fc');
    }

    for (let i = 0; i < cages.length; i++) {
      const cage = cages[i];
      if (!cage.rescued && Math.hypot(cage.x + cage.w / 2 - cx, cage.y + cage.h / 2 - cy) < 180) {
        unlockCage(cage);
      }
    }

    pushHud(true);
  };

  const updateTick = () => {
    frames++;
    if (paused) return;

    // Ambient background embers advance at consistent 60Hz even during cutscenes/ending
    envRenderer.update();

    if (ended) {
      if (boss.defeated && boss.isFinal && !player.isGrounded) {
        player.vy = Math.min(player.vy + 0.56, 12);
        const prevBottom = player.y + player.height;
        player.y += player.vy;
        for (let i = 0; i < stage.platforms.length; i++) {
          const p = stage.platforms[i];
          if (
            player.x + player.width > p.x + 2 &&
            player.x < p.x + p.w - 2 &&
            prevBottom <= p.y + 14 &&
            player.y + player.height >= p.y
          ) {
            player.y = p.y - player.height;
            player.vy = 0;
            player.isGrounded = true;
            break;
          }
        }
      }
      // Keep particles alive for BOTH Victory fireworks and the 420ms Game Over burst!
      particles.update();
      return;
    }

    if (cutscene.active) {
      particles.update();
      return;
    }

    if (comboTimer > 0) {
      comboTimer--;
      if (comboTimer === 0) combo = 0;
    }
    if (player.invulnFrames > 0) player.invulnFrames--;
    if (player.specialCooldown > 0) player.specialCooldown--;
    if (player.shieldTimer > 0) player.shieldTimer--;
    if (player.attackAnimFrames > 0) player.attackAnimFrames--;

    if (keysRef.current.special) {
      keysRef.current.special = false;
      triggerSpecial();
    }

    const hasDoubleJump = rescuedSet.has('muichiro');
    const hasGravityFloat = rescuedSet.has('chuuya');

    const GRAVITY = hasGravityFloat ? 0.42 : 0.56;
    const ACCEL = 0.9;
    const MAX_SPEED = 5.45;
    const JUMP_FORCE = hasGravityFloat ? -14.2 : -13.2;

    if (keysRef.current.left) {
      player.vx = Math.max(player.vx - ACCEL, -MAX_SPEED);
      player.facingLeft = true;
    } else if (keysRef.current.right) {
      player.vx = Math.min(player.vx + ACCEL, MAX_SPEED);
      player.facingLeft = false;
    } else {
      player.vx *= 0.78;
      if (Math.abs(player.vx) < 0.08) player.vx = 0;
    }

    if (player.isGrounded) player.coyoteFrames = 8;
    else if (player.coyoteFrames > 0) player.coyoteFrames--;

    const jumpDown = Boolean(keysRef.current.jump);
    const jumpJustPressed = jumpDown && !jumpWasDown;
    jumpWasDown = jumpDown;

    if (player.jumpCooldown > 0) player.jumpCooldown--;
    if (jumpDown && player.jumpCooldown === 0 && player.coyoteFrames > 0) {
      player.vy = JUMP_FORCE;
      player.isGrounded = false;
      player.coyoteFrames = 0;
      player.doubleJumpsUsed = 0;
      player.jumpCooldown = 14;
      synth.playSfx('jump');
      particles.addDust(player.x + player.width / 2, player.y + player.height);
    } else if (jumpJustPressed && hasDoubleJump && player.doubleJumpsUsed < 1 && player.coyoteFrames === 0) {
      // Edge-triggered double jump so holding Jump never burns Muichiro's air jump!
      player.vy = JUMP_FORCE * 0.92;
      player.doubleJumpsUsed = 1;
      player.jumpCooldown = 12;
      synth.playSfx('jump');
      particles.addExplosion(player.x + player.width / 2, player.y + player.height, '#8ecae6', 9);
    }

    player.vy = Math.min(player.vy + GRAVITY, 15);
    const prevBottom = player.y + player.height;
    player.x += player.vx;
    player.y += player.vy;

    // Horizontal boundaries (lock near boss arena once boss activates!)
    const minWorldX = boss.active && !boss.defeated ? Math.max(0, boss.triggerX - 20) : 0;
    const maxWorldX = stage.length - player.width - 12;
    if (player.x < minWorldX) player.x = minWorldX;
    else if (player.x > maxWorldX) player.x = maxWorldX;

    // One-way top platform landings
    player.isGrounded = false;
    for (let i = 0; i < stage.platforms.length; i++) {
      const p = stage.platforms[i];
      if (
        player.vy >= 0 &&
        player.x + player.width > p.x + 2 &&
        player.x < p.x + p.w - 2 &&
        prevBottom <= p.y + 12 &&
        player.y + player.height >= p.y
      ) {
        player.y = p.y - player.height;
        player.vy = 0;
        player.isGrounded = true;
        player.doubleJumpsUsed = 0;
        // Record safe recovery point with edge margin (never respawn over a pit!)
        if (player.x >= p.x + 12 && player.x + player.width <= p.x + p.w - 12) {
          player.lastSafeX = player.x;
          player.lastSafeY = p.y - player.height;
        }
        break;
      }
    }

    // Safe pit fall recovery (respawn on last solid ledge with zero blind knockback)
    if (player.y > VIEW_H + 80) {
      if (checkpoint.activated && player.lastSafeX < checkpoint.x) {
        player.x = checkpoint.x;
        player.y = checkpoint.y - player.height - 6;
      } else {
        player.x = player.lastSafeX;
        player.y = player.lastSafeY - 6;
      }
      player.vx = 0;
      player.vy = 0;
      player.doubleJumpsUsed = 0;
      player._compPos = null;
      damagePlayer(null, true);
    }

    // Fixed-60Hz pose timer decrement (never inside render!)
    if (Math.abs(player.vx) > 0.4 || !player.isGrounded || player.attackAnimFrames > 0) {
      player.poseMode = null;
    } else if (player.poseMode && player.poseTimer > 0) {
      player.poseTimer--;
      if (player.poseTimer <= 0) player.poseMode = null;
    }

    // Fixed-60Hz companion squad grounding & lerp
    updateCompanions(activeRescues, player, stage.platforms);

    // Melee katana slash
    if (player.attackCooldown > 0) player.attackCooldown--;
    if (keysRef.current.attack && player.attackCooldown === 0) {
      player.attackCooldown = 16;
      player.attackAnimFrames = 14;
      synth.playSfx('sword');

      const reach = 78;
      const sx0 = player.facingLeft ? player.x - reach : player.x - 8;
      const sx1 = player.facingLeft ? player.x + player.width + 8 : player.x + player.width + reach;
      const fxX = player.facingLeft ? player.x - 28 : player.x + player.width + 28;
      particles.addFxAnim('slash_h', fxX, player.y + player.height / 2, 54, 14, false, player.facingLeft ? Math.PI : 0);

      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (e.hp > 0 && e.x + e.w > sx0 && e.x < sx1 && Math.abs(e.y + e.h / 2 - (player.y + player.height / 2)) < 58) {
          damageEnemy(e, 1);
        }
      }

      if (boss.active && !boss.defeated && boss.x + boss.w > sx0 && boss.x < sx1 && Math.abs(boss.y + boss.h / 2 - (player.y + player.height / 2)) < 96) {
        damageBoss(2);
      }

      for (let i = 0; i < cages.length; i++) {
        const cage = cages[i];
        if (!cage.rescued && cage.x + cage.w > sx0 - 18 && cage.x < sx1 + 18 && Math.abs(cage.y - player.y) < 92) {
          unlockCage(cage);
        }
      }
    }

    // Checkpoint trigger
    if (!checkpoint.activated && Math.abs(player.x - checkpoint.x) < 48) {
      checkpoint.activated = true;
      player.hp = MAX_HP;
      synth.playSfx('checkpoint');
      particles.addStarBurst(checkpoint.x, checkpoint.y - 44, '#ffd13b', 18);
      particles.addFloatingText(checkpoint.x, checkpoint.y - 76, 'CHECKPOINT!', '#ffd13b', 15);
      pushHud(true);
    }

    // Gems pickup
    const pcx = player.x + player.width / 2;
    const pcy = player.y + player.height / 2;
    for (let i = 0; i < gems.length; i++) {
      const g = gems[i];
      if (g.collected) continue;
      if (Math.hypot(pcx - g.x, pcy - g.y) < 32) {
        g.collected = true;
        gemsCollected++;
        synth.playSfx('gem');
        particles.addExplosion(g.x, g.y, '#ffd13b', 6, 0.7);
        awardScore(g.value, g.x, g.y - 8, '#fde047');
      }
    }

    // HP potions
    for (let i = 0; i < potions.length; i++) {
      const pt = potions[i];
      if (pt.collected) continue;
      if (Math.hypot(pcx - pt.x, pcy - pt.y) < 34) {
        pt.collected = true;
        player.hp = Math.min(MAX_HP, player.hp + 2);
        synth.playSfx('potion');
        particles.addStarBurst(pt.x, pt.y, '#4ade80', 14);
        particles.addFloatingText(pt.x, pt.y - 12, '+2 HP!', '#4ade80', 15);
        pushHud(true);
      }
    }

    // Projectiles update (O(1) swap-and-pop removal)
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const b = projectiles[i];
      b.x += b.vx;
      b.y += b.vy;
      b.life--;
      let remove = b.life <= 0;

      if (b.fromPlayer) {
        for (let ei = 0; ei < enemies.length; ei++) {
          const e = enemies[ei];
          if (e.hp > 0 && b.x > e.x - b.radius && b.x < e.x + e.w + b.radius && b.y > e.y - b.radius && b.y < e.y + e.h + b.radius) {
            damageEnemy(e, b.damage, b.color);
            if (!b.pierce) remove = true;
          }
        }
        if (boss.active && !boss.defeated && b.x > boss.x - b.radius && b.x < boss.x + boss.w + b.radius && b.y > boss.y - b.radius && b.y < boss.y + boss.h + b.radius) {
          damageBoss(b.damage, b.color);
          remove = true;
        }
      } else if (b.x > player.x && b.x < player.x + player.width && b.y > player.y && b.y < player.y + player.height) {
        damagePlayer(b.vx < 0 ? -4.5 : 4.5);
        remove = true;
      }

      if (remove) {
        const last = projectiles.length - 1;
        projectiles[i] = projectiles[last];
        projectiles.pop();
      }
    }

    // Update enemies
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.hp <= 0) continue;
      if (e.hitFlash > 0) e.hitFlash--;

      if (e.ai === 'float' || e.ai === 'swoop' || e.ai === 'phase') {
        e.x += e.dir * e.speed;
        if (e.x > e.baseX + e.range) e.dir = -1;
        if (e.x < e.baseX - e.range) e.dir = 1;
        const amp = e.ai === 'swoop' ? 42 : 24;
        e.y = e.baseY + Math.sin(frames / (e.ai === 'swoop' ? 18 : 26) + e.id) * amp;
        if (e.ai === 'phase') e.phaseAlpha = 0.55 + 0.45 * Math.sin(frames / 22 + e.id);
      } else {
        if (e.ai === 'charge' && Math.abs(player.x - e.x) < 260 && Math.abs(player.y - e.y) < 110) {
          e.dir = player.x < e.x ? -1 : 1;
          const nextX = e.x + e.dir * e.speed * 1.45;
          // Keep charging enemies within their patrol bounds so they don't sprint into pits
          if (nextX >= e.baseX - e.range - 20 && nextX <= e.baseX + e.range + 20) {
            e.x = nextX;
          }
        } else {
          e.x += e.dir * e.speed;
          if (e.x > e.baseX + e.range) e.dir = -1;
          if (e.x < e.baseX - e.range) e.dir = 1;
        }

        if (e.ai === 'hop' || e.ai === 'leap') {
          e.hopTimer--;
          if (e.onGround && e.hopTimer <= 0) {
            e.vy = e.ai === 'hop' ? -9.2 : -8.0;
            e.hopTimer = e.ai === 'hop' ? 75 : 105;
            e.onGround = false;
          }
        }

        e.vy = Math.min(e.vy + 0.52, 12);
        const ePrevBottom = e.y + e.h;
        e.y += e.vy;
        e.onGround = false;
        if (e.vy >= 0) {
          for (let pi = 0; pi < stage.platforms.length; pi++) {
            const p = stage.platforms[pi];
            if (e.x + e.w > p.x && e.x < p.x + p.w && ePrevBottom <= p.y + 12 && e.y + e.h >= p.y) {
              e.y = p.y - e.h;
              e.vy = 0;
              e.onGround = true;
              break;
            }
          }
        }

        // Cull fallen enemies silently so they don't tick forever at y -> infinity
        if (e.y > VIEW_H + 100) {
          e.hp = 0;
          continue;
        }

        if (e.ai === 'ranged' && Math.abs(player.x - e.x) < 420) {
          e.shootTimer--;
          if (e.shootTimer <= 0) {
            const dir = player.x < e.x ? -1 : 1;
            e.dir = dir;
            projectiles.push({
              x: e.x + (dir < 0 ? 0 : e.w),
              y: e.y + e.h * 0.36,
              vx: dir * 4.4,
              vy: 0,
              radius: 9,
              life: 140,
              fromPlayer: false,
              color: '#f97316',
              fx: 'fireball',
            });
            e.shootTimer = 115;
          }
        }
      }

      if (player.invulnFrames === 0 && player.x + player.width > e.x + 4 && player.x < e.x + e.w - 4 && player.y + player.height > e.y + 4 && player.y < e.y + e.h - 4) {
        damagePlayer(player.x < e.x ? -4.8 : 4.8);
      }
    }

    // Boss activation & behavior
    if (!boss.active && !boss.defeated && player.x > boss.triggerX) {
      boss.active = true;
      particles.triggerShake(14, 7);
      particles.addFloatingText(boss.x + boss.w / 2, boss.y - 24, `${boss.name}!`, boss.color, 18);
      pushHud(true);
    }

    if (boss.active && !boss.defeated) {
      if (boss.hitFlash > 0) boss.hitFlash--;
      if (boss.attackAnimTimer > 0) boss.attackAnimTimer--;

      boss.x += boss.dir * boss.speed * (boss.phase === 2 ? 1.25 : 1);
      if (boss.x < boss.arenaMinX) boss.dir = 1;
      if (boss.x + boss.w > boss.arenaMaxX) boss.dir = -1;

      if (boss.floating) {
        boss.y = (boss.isFinal ? 175 : 225) + Math.sin(frames / 22) * (boss.isFinal ? 68 : 48);
      }

      boss.attackTimer--;
      // Brief visual telegraph before firing
      if (boss.attackTimer === 16) boss.attackAnimTimer = 44;
      if (boss.attackTimer <= 0) {
        boss.attackAnimTimer = 28;
        const dx = player.x + player.width / 2 - (boss.x + boss.w / 2);
        const dy = player.y + player.height / 2 - (boss.y + boss.h / 2);
        const base = Math.atan2(dy, dx);
        const spd = boss.isFinal ? 4.8 : 4.1;
        if (boss.isFinal && boss.phase === 2) {
          for (let ai = -1; ai <= 1; ai++) {
            const ang = base + ai * 0.22;
            projectiles.push({
              x: boss.x + boss.w / 2,
              y: boss.y + boss.h / 2,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              radius: 10,
              life: 165,
              fromPlayer: false,
              color: boss.color,
              fx: 'fireball',
            });
          }
        } else {
          projectiles.push({
            x: boss.x + boss.w / 2,
            y: boss.y + boss.h / 2,
            vx: Math.cos(base) * spd,
            vy: Math.sin(base) * spd,
            radius: 10,
            life: 165,
            fromPlayer: false,
            color: boss.color,
            fx: 'fireball',
          });
        }
        boss.attackTimer = boss.isFinal ? (boss.phase === 2 ? 78 : 96) : 108;
      }

      // Boss Dragon summon in Final Boss Phase 2
      if (boss.dragon) {
        const d = boss.dragon;
        if (d.breathTimer > 0) d.breathTimer--;
        d.x += d.dir * 3.1;
        if (d.x < boss.arenaMinX - 40) d.dir = 1;
        if (d.x > boss.arenaMaxX + 40) d.dir = -1;
        d.y = 108 + Math.sin(frames / 18) * 28;
        d.timer--;
        if (d.timer <= 0) {
          d.breathTimer = 32;
          projectiles.push({
            x: d.x + 28,
            y: d.y + 38,
            vx: d.dir * 1.4,
            vy: 3.6,
            radius: 10,
            life: 130,
            fromPlayer: false,
            color: '#fb923c',
            fx: 'fire_ball',
          });
          d.timer = 95;
        }
      }

      if (player.invulnFrames === 0 && player.x + player.width > boss.x + 8 && player.x < boss.x + boss.w - 8 && player.y + player.height > boss.y + 8 && player.y < boss.y + boss.h - 6) {
        damagePlayer(player.x < boss.x ? -5.5 : 5.5);
      }
    }

    // Stage clear gate check (non-final stages)
    if (!boss.isFinal && boss.defeated && player.x > stage.length - 140) {
      ended = true;
      synth.playSfx('stageClear');
      onStageClear({ score, gemsCollected, gemsTotal: stageGemsTotal, rescuedIds: [...rescuedSet] });
    }

    // Smooth camera lerp clamped cleanly to stage width
    const targetCamX = Math.max(0, Math.min(player.x - viewW * 0.34, Math.max(0, stage.length - viewW)));
    cameraX += (targetCamX - cameraX) * 0.1;

    particles.update();
    if (frames % 3 === 0) pushHud();
  };

  const drawPotion = (ctx, x, y) => {
    // Crisp zero-shadowBlur vector emerald HP potion (consistent across Android & iOS!)
    ctx.fillStyle = 'rgba(74, 222, 128, 0.22)';
    ctx.beginPath();
    ctx.arc(x, y + 1, 13, 0, Math.PI * 2);
    ctx.fill();
    // Cork & neck
    ctx.fillStyle = '#d6a46c';
    ctx.fillRect(x - 3, y - 10, 6, 3);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(x - 3.5, y - 7, 7, 3);
    // Flask body & liquid
    ctx.fillStyle = '#052e16';
    ctx.beginPath();
    ctx.arc(x, y + 2, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.arc(x, y + 2, 6, 0, Math.PI * 2);
    ctx.fill();
    // Specular glint
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(x - 3.5, y - 1.5, 2, 4);
  };

  const render = () => {
    const sx = particles.shakeX;
    const sy = particles.shakeY;
    const rCamX = Math.round(cameraX);
    if (sx !== 0 || sy !== 0) {
      ctx.save();
      ctx.translate(sx, sy);
    }

    // 1. Background & parallax
    envRenderer.drawBackground(ctx, stage, rCamX, viewW, frames);

    // 2. Stage platforms
    envRenderer.drawPlatforms(ctx, stage, rCamX, viewW);

    // 3. Checkpoint & Stage Gate
    envRenderer.drawCheckpoint(ctx, checkpoint, rCamX, viewW, frames);
    if (!boss.isFinal) {
      envRenderer.drawGate(ctx, stage.length - 96, WORLD_GROUND_Y, boss.defeated, rCamX, viewW, frames);
    }

    // 4. Gems (animated from fx atlas)
    for (let i = 0; i < gems.length; i++) {
      const g = gems[i];
      if (g.collected) continue;
      const gx = g.x - rCamX;
      if (gx < -30 || gx > viewW + 30) continue;
      const bob = Math.sin(frames / 10 + g.id) * 4;
      drawAtlasCentered(ctx, 'fx', `gem_${g.color}`, Math.floor(frames / 6) + g.id, gx, g.y + bob, 22, false);
    }

    // 5. HP Potions (cached crisp vector flask — zero shadowBlur!)
    for (let i = 0; i < potions.length; i++) {
      const p = potions[i];
      if (p.collected) continue;
      const px = Math.round(p.x - rCamX);
      if (px < -30 || px > viewW + 30) continue;
      const bob = Math.round(Math.sin(frames / 12 + p.id) * 4);
      drawPotion(ctx, px, Math.round(p.y + bob));
    }

    // 6. Prison Cages
    envRenderer.drawCages(ctx, cages, rCamX, viewW, frames, player);

    // 7. Monsters + contact shadows + bordered HP bars
    const enemyFlipMap = atlases.enemies?.flipDefault || {};
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.hp <= 0) continue;
      const ex = e.x - rCamX;
      if (ex < -80 || ex > viewW + 80) continue;
      const groupName = e.type === 'toad' ? (e.onGround ? 'toad_idle' : 'toad_jump') : e.type;
      const cx = Math.round(ex + e.w / 2);
      const groundY = Math.round(e.y + e.h + 2);
      if (e.onGround) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
        ctx.beginPath();
        ctx.ellipse(cx, groundY - 1, Math.round(e.w * 0.42), 4, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      drawAtlasFrame(ctx, 'enemies', groupName, Math.floor(frames / 5) + e.id, cx, groundY, e.renderH, e.dir < 0, {
        flipDefault: Boolean(enemyFlipMap[groupName]),
        alpha: e.hitFlash > 0 ? 0.5 : e.phaseAlpha,
        smooth: false,
      });

      if (e.hp < e.maxHp) {
        const bw = 34;
        const bx = cx - bw / 2;
        const by = Math.round(e.y - 11);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, 6);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(bx, by, Math.round((e.hp / e.maxHp) * bw), 4);
      }
    }

    // 8. Boss & Dragon (soft backlight halo on dark Final Boss so silhouette pops clearly!)
    if (boss.active && !boss.defeated) {
      const bcx = Math.round(boss.x - rCamX + boss.w / 2);
      const bgy = Math.round(boss.y + boss.h + 4);
      if (boss.isFinal) {
        ctx.fillStyle = boss.attackAnimTimer > 0 ? 'rgba(255, 59, 107, 0.24)' : 'rgba(168, 85, 247, 0.16)';
        ctx.beginPath();
        ctx.ellipse(bcx, Math.round(boss.y + boss.h * 0.48), 58, 66, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
        ctx.beginPath();
        ctx.ellipse(bcx, bgy - 2, Math.round(boss.w * 0.45), 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      const bGroup = boss.attackAnimTimer > 0 && boss.attackAnim ? boss.attackAnim : boss.anim;
      const facingLeft = player.x + player.width / 2 < boss.x + boss.w / 2;
      drawAtlasFrame(ctx, 'enemies', bGroup, Math.floor(frames / 6), bcx, bgy, boss.renderH, facingLeft, {
        flipDefault: Boolean(enemyFlipMap[bGroup]),
        alpha: boss.hitFlash > 0 ? 0.55 : 1,
        smooth: false,
      });

      if (boss.dragon) {
        const d = boss.dragon;
        const dGroup = d.breathTimer > 0 ? 'dragon_breath' : 'dragon';
        drawAtlasFrame(ctx, 'enemies', dGroup, Math.floor(frames / 6), Math.round(d.x - rCamX + 40), Math.round(d.y + 56), 72, d.dir < 0, {
          flipDefault: Boolean(enemyFlipMap[dGroup]),
          smooth: false,
        });
      }
    }

    // 9. Companions trail (positions updated at fixed 60Hz inside updateTick!)
    let nearEnemy = boss.active && !boss.defeated && Math.abs(boss.x - player.x) < 250;
    if (!nearEnemy) {
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (e.hp > 0 && Math.abs(e.x - player.x) < 165) {
          nearEnemy = true;
          break;
        }
      }
    }
    drawCompanions(ctx, activeRescues, player, rCamX, frames, nearEnemy);

    // 10. Akari (spotlight ring grounded cleanly onto the floor beneath her!)
    const akariCx = Math.round(player.x - rCamX + player.width / 2);
    const akariGy = Math.round(player.y + player.height + 2);
    const heroPulse = 0.5 + 0.5 * Math.sin(frames / 9);
    const ringSurf = resolveSupportSurface(player.x, player.y + player.height, player.width / 2, stage.platforms, _akariFloor);
    const ringGy = player.isGrounded ? akariGy : Math.round(ringSurf.feetY + 2);
    const airDist = Math.max(0, ringSurf.feetY - (player.y + player.height));
    const ringScale = Math.max(0.55, 1 - airDist / 160);

    ctx.fillStyle = 'rgba(255, 59, 107, 0.28)';
    ctx.beginPath();
    ctx.ellipse(akariCx, ringGy - 1, (22 + heroPulse * 3) * ringScale, 6 * ringScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 209, 59, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(akariCx, ringGy - 1, (18 + heroPulse * 2) * ringScale, 4.5 * ringScale, 0, 0, Math.PI * 2);
    ctx.stroke();

    const isFinalVictory = ended && boss.defeated && boss.isFinal;
    const isBlink = !isFinalVictory && player.invulnFrames > 0 && player.invulnFrames % 6 < 3;
    let state = 'idle';
    if (isFinalVictory) {
      state = 'victory';
    } else if (player.poseMode && player.poseTimer > 0) {
      state = player.poseMode;
    } else if (player.attackAnimFrames > 0) {
      state = 'attack';
    } else if (!player.isGrounded) {
      state = 'jump';
    } else if (Math.abs(player.vx) > 0.4) {
      state = 'running';
    }
    const animIdx =
      state === 'victory' || state === 'hurt'
        ? Math.floor((frames - (player.poseStartFrame || 0)) / (state === 'victory' ? 14 : 8))
        : Math.floor(frames / (state === 'attack' ? 3 : 5));
    drawAtlasFrame(ctx, 'akari', state, animIdx, akariCx, akariGy, 76, player.facingLeft, {
      flipDefault: false,
      smooth: false,
      alpha: isBlink ? 0.48 : 1,
    });

    // Crisp floating ▼ hero marker above Akari's head (hidden during Final Victory celebration)
    if (!isFinalVictory) {
      const arrowY = Math.round(akariGy - 86 + Math.sin(frames / 8) * 3);
      ctx.beginPath();
      ctx.moveTo(akariCx - 6, arrowY - 7);
      ctx.lineTo(akariCx + 6, arrowY - 7);
      ctx.lineTo(akariCx, arrowY + 2);
      ctx.closePath();
      ctx.fillStyle = '#ffd13b';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#ff3b6b';
      ctx.stroke();
    }

    // Water Shield aura bubble
    if (player.shieldTimer > 0 && !isFinalVictory) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.65 + 0.25 * Math.sin(frames / 6);
      ctx.beginPath();
      ctx.arc(akariCx, Math.round(player.y + player.height / 2), 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 11. Projectiles (larger, more legible fire_ball scale on small phone screens!)
    for (let i = 0; i < projectiles.length; i++) {
      const b = projectiles[i];
      const bx = b.x - rCamX;
      if (bx < -40 || bx > viewW + 40) continue;
      if (b.fx === 'slash_h' || b.fx === 'fireball' || b.fx === 'fire_ball') {
        const ang = Math.atan2(b.vy, b.vx);
        const isFire = b.fx === 'fireball' || b.fx === 'fire_ball';
        if (isFire) {
          ctx.fillStyle = 'rgba(255, 160, 60, 0.35)';
          ctx.beginPath();
          ctx.arc(Math.round(bx), Math.round(b.y), b.radius * 1.35, 0, Math.PI * 2);
          ctx.fill();
        }
        drawAtlasCentered(ctx, 'fx', isFire ? 'fire_ball' : b.fx, Math.floor(frames / 4), bx, b.y, b.radius * (isFire ? 3.4 : 2.2), false, ang);
      } else {
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(Math.round(bx), Math.round(b.y), b.radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 12. Particles, FX animations, floating texts
    particles.draw(ctx, rCamX);

    // 13. Rescue cutscene overlay
    drawRescueCutscene(ctx, cutscene, viewW, VIEW_H, frames);

    if (sx !== 0 || sy !== 0) {
      ctx.restore();
    }
  };

  renderNow = render;
  let rafId = null;
  let lastTs = performance.now();
  let acc = 0;

  const loop = (ts) => {
    const dt = Math.min(0.1, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    acc += dt;
    while (acc >= STEP) {
      updateTick();
      acc -= STEP;
    }
    render();
    rafId = requestAnimationFrame(loop);
  };

  const onPointerDown = (e) => {
    synth.init();
    if (cutscene.active && isInsideCutsceneDismiss(e.clientX, e.clientY, canvas)) {
      cutscene.active = false;
      synth.playSfx('unlock');
    }
  };

  const onOrientation = () => {
    if (orientTimer) clearTimeout(orientTimer);
    orientTimer = setTimeout(resizeCanvas, 120);
  };

  const ro = typeof ResizeObserver !== 'undefined' && canvas.parentElement
    ? new ResizeObserver(() => resizeCanvas())
    : null;
  if (ro) ro.observe(canvas.parentElement);

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', onOrientation);
  render();
  rafId = requestAnimationFrame(loop);

  return {
    destroy() {
      cancelAnimationFrame(rafId);
      if (endTimer) clearTimeout(endTimer);
      if (orientTimer) clearTimeout(orientTimer);
      if (ro) ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', resizeCanvas);
      window.removeEventListener('orientationchange', onOrientation);
    },
    setPaused(next) {
      paused = next;
    },
    dismissCutscene() {
      if (cutscene.active) {
        cutscene.active = false;
        synth.playSfx('unlock');
      }
    },
    isCutsceneActive() {
      return cutscene.active;
    },
    triggerSpecial,
    resizeCanvas,
  };
}
