import { atlases, drawAtlasCentered, drawAtlasFrame } from './atlasLoader';
import { CHARACTERS, ENEMY_DEFS, STAGES, VIEW_H } from './levelsConfig';
import { EnvironmentRenderer } from './environmentRenderer';
import { ParticleEngine } from './particleEngine';
import { drawCompanions } from './companionRenderer';
import { drawRescueCutscene, isInsideCutsceneDismiss } from './cutsceneRenderer';
import { synth } from './soundSynth';

const STEP = 1 / 60;
const MAX_HP = 5;
const SPECIAL_COOLDOWN_FRAMES = 270; // 4.5s at 60Hz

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
  const spawnX = startAtBoss && stage.boss
    ? Math.max(90, stage.boss.triggerX + 120)
    : startAtCheckpoint && stage.checkpoint
      ? stage.checkpoint.x
      : 90;
  const spawnY = 368;

  const player = {
    x: spawnX,
    y: spawnY,
    vx: 0,
    vy: 0,
    width: 30,
    height: 48,
    hp: MAX_HP,
    isGrounded: false,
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
    history: Array.from({ length: 120 }, () => ({ x: spawnX, y: spawnY })),
  };

  let score = initialScore || 0;
  let combo = 0;
  let comboTimer = 0;
  let gemsCollected = 0;
  let stageGemsTotal = stage.gems.length;
  let checkpoint = { ...stage.checkpoint, activated: startAtCheckpoint };
  let paused = false;
  let ended = false;
  let frames = 0;
  let cameraX = Math.max(0, spawnX - viewW * 0.32);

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
      shootTimer: 90 + (i * 35) % 80,
      hopTimer: 50 + (i * 25) % 40,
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

  const projectiles = [];
  const cutscene = { active: false, char: null };

  const getActiveRescues = () => CHARACTERS.filter((c) => !c.isHero && rescuedSet.has(c.id));

  let lastHudSig = '';
  const pushHud = (force = false) => {
    const rescuedIds = getActiveRescues().map((c) => c.id);
    const sig = `${player.hp}|${score}|${combo}|${Math.ceil(comboTimer / 6)}|${gemsCollected}|${Math.ceil(player.specialCooldown / 15)}|${player.shieldTimer > 0}|${rescuedIds.join(',')}|${checkpoint.activated}|${boss.active && !boss.defeated ? boss.health : -1}`;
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
      rescuedList: getActiveRescues(),
      checkpointReached: checkpoint.activated,
      stageName: stage.name,
      stageIndex: stage.index,
      boss: boss.active && !boss.defeated ? { name: boss.name, hp: boss.health, maxHp: boss.maxHealth } : null,
    });
  };
  pushHud(true);

  const awardScore = (basePts, x, y, color = '#ffd13b', prefix = '') => {
    combo = Math.min(8, combo + 1);
    comboTimer = 180; // 3 seconds to keep combo alive
    const mult = combo >= 2 ? combo : 1;
    const gained = basePts * mult;
    score += gained;
    const label = prefix || (mult > 1 ? `+${gained} x${mult}!` : `+${gained}`);
    particles.addFloatingText(x, y, label, mult >= 3 ? '#ff3b6b' : color, mult >= 3 ? 16 : 13);
  };

  const damagePlayer = (knockX = 0) => {
    if (player.invulnFrames > 0 || ended) return;
    if (player.shieldTimer > 0) {
      player.shieldTimer = Math.max(0, player.shieldTimer - 90);
      player.invulnFrames = 38;
      synth.playSfx('gem');
      particles.addFxAnim('energy_field', player.x + player.width / 2, player.y + player.height / 2, 72, 18);
      particles.addFloatingText(player.x + player.width / 2, player.y - 8, 'BLOCKED!', '#38bdf8', 13);
      pushHud(true);
      return;
    }

    // Passive Giyu shield absorbs 1 extra hit every ~8s? We give a free graze pulse
    player.hp = Math.max(0, player.hp - 1);
    player.invulnFrames = 62;
    player.poseMode = 'hurt';
    player.poseTimer = 28;
    player.poseStartFrame = frames;
    player.vx = knockX || (player.facingLeft ? 4.2 : -4.2);
    player.vy = -4.8;
    combo = 0;
    comboTimer = 0;
    synth.playSfx('hit');
    particles.triggerShake(14, 9);
    particles.addExplosion(player.x + player.width / 2, player.y + player.height / 2, '#ef4444', 14);
    pushHud(true);

    if (player.hp <= 0) {
      ended = true;
      setTimeout(() => {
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
      };
      particles.triggerShake(24, 12);
      particles.addFloatingText(boss.x + boss.w / 2, boss.y - 16, 'DRAGON SUMMONED!', '#fb923c', 18);
    }

    if (boss.health <= 0 && !boss.defeated) {
      boss.defeated = true;
      boss.dragon = null;
      particles.triggerShake(32, 12);
      particles.addExplosion(boss.x + boss.w / 2, boss.y + boss.h / 2, '#ffd13b', 42, 1.3);
      particles.addConfettiBurst(boss.x + boss.w / 2, boss.y + boss.h / 2, 80);
      awardScore(boss.isFinal ? 5000 : 1500, boss.x + boss.w / 2, boss.y - 10, '#ffd13b', boss.isFinal ? 'VICTORY! +5000' : 'GUARDIAN DOWN!');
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
        setTimeout(() => {
          onVictory({ score, gemsCollected, rescuedIds: [...rescuedSet] });
        }, 1900);
      }
    }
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

    // Akari base wave (upgraded by Yuta if rescued!)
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

    if (hasMuichiro) {
      player.vy = Math.min(player.vy, -9.5);
      particles.addFxAnim('slash_c', cx, cy, 128, 22, true);
      enemies.forEach((e) => {
        if (Math.hypot(e.x + e.w / 2 - cx, e.y + e.h / 2 - cy) < 165) {
          damageEnemy(e, 2, '#8ecae6');
        }
      });
    }

    if (hasChuuya) {
      particles.addExplosion(cx, cy, '#fb8500', 22, 1.3);
      particles.addFloatingText(cx, cy - 58, 'GRAVITY CRUSH!', '#fb8500', 14);
      enemies.forEach((e) => {
        if (Math.hypot(e.x + e.w / 2 - cx, e.y + e.h / 2 - cy) < 250) {
          damageEnemy(e, 3, '#fb8500');
        }
      });
      if (boss.active && !boss.defeated && Math.hypot(boss.x + boss.w / 2 - cx, boss.y + boss.h / 2 - cy) < 250) {
        damageBoss(3, '#fb8500');
      }
    }

    if (hasGiyu) {
      player.shieldTimer = 240; // 4s water shield
      synth.playGiyuSlash();
      particles.addFxAnim('energy_field', cx, cy, 88, 26);
      particles.addFloatingText(cx, cy - 76, 'DEAD CALM!', '#38bdf8', 14);
    }

    // Break nearby cages on special too
    cages.forEach((cage) => {
      if (!cage.rescued && Math.hypot(cage.x + cage.w / 2 - cx, cage.y + cage.h / 2 - cy) < 180) {
        unlockCage(cage);
      }
    });

    pushHud(true);
  };

  const unlockCage = (cage) => {
    cage.rescued = true;
    rescuedSet.add(cage.charId);
    const charObj = CHARACTERS.find((c) => c.id === cage.charId);
    synth.playSfx('unlock');
    particles.triggerShake(18, 9);
    particles.addRescueEnergyBurst(cage.x + cage.w / 2, cage.y + cage.h / 2, charObj?.color || '#a855f7');
    particles.addStarBurst(cage.x + cage.w / 2, cage.y + cage.h / 2, charObj?.color || '#ffd13b', 24);
    player.hp = Math.min(MAX_HP, player.hp + 1);
    awardScore(500, cage.x + cage.w / 2, cage.y - 12, charObj?.color || '#ffd13b', `${charObj?.name || 'ALLY'} SAVED!`);
    cutscene.active = true;
    cutscene.char = charObj;
    pushHud(true);
  };

  const updateTick = () => {
    frames++;
    if (paused) return;
    if (ended) {
      if (boss.defeated && boss.isFinal) {
        if (!player.isGrounded) {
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
        particles.update();
      }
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

    // Coyote time makes mobile platforming feel super forgiving!
    if (player.isGrounded) player.coyoteFrames = 8;
    else if (player.coyoteFrames > 0) player.coyoteFrames--;

    if (player.jumpCooldown > 0) player.jumpCooldown--;
    if (keysRef.current.jump && player.jumpCooldown === 0) {
      if (player.coyoteFrames > 0) {
        player.vy = JUMP_FORCE;
        player.isGrounded = false;
        player.coyoteFrames = 0;
        player.doubleJumpsUsed = 0;
        player.jumpCooldown = 14;
        synth.playSfx('jump');
        particles.addDust(player.x + player.width / 2, player.y + player.height);
      } else if (hasDoubleJump && player.doubleJumpsUsed < 1) {
        player.vy = JUMP_FORCE * 0.92;
        player.doubleJumpsUsed = 1;
        player.jumpCooldown = 14;
        synth.playSfx('jump');
        particles.addExplosion(player.x + player.width / 2, player.y + player.height, '#8ecae6', 9);
      }
    }

    player.vy = Math.min(player.vy + GRAVITY, 15);
    const prevBottom = player.y + player.height;
    player.x += player.vx;
    player.y += player.vy;

    // Horizontal boundaries (lock inside boss arena once boss activates!)
    const minWorldX = boss.active && !boss.defeated ? boss.arenaMinX - 80 : 0;
    const maxWorldX = stage.length - player.width - 12;
    player.x = Math.max(minWorldX, Math.min(maxWorldX, player.x));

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
        break;
      }
    }

    // Pit fall recovery
    if (player.y > VIEW_H + 80) {
      player.x = checkpoint.activated ? checkpoint.x : Math.max(90, player.x - 180);
      player.y = 260;
      player.vx = 0;
      player.vy = 0;
      damagePlayer(0);
    }

    // Trail history
    player.history.push({ x: player.x, y: player.y });
    if (player.history.length > 120) player.history.shift();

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

      enemies.forEach((e) => {
        if (e.hp > 0 && e.x + e.w > sx0 && e.x < sx1 && Math.abs(e.y + e.h / 2 - (player.y + player.height / 2)) < 58) {
          damageEnemy(e, 1);
        }
      });

      if (boss.active && !boss.defeated && boss.x + boss.w > sx0 && boss.x < sx1 && Math.abs(boss.y + boss.h / 2 - (player.y + player.height / 2)) < 96) {
        damageBoss(2);
      }

      cages.forEach((cage) => {
        if (!cage.rescued && cage.x + cage.w > sx0 - 18 && cage.x < sx1 + 18 && Math.abs(cage.y - player.y) < 92) {
          unlockCage(cage);
        }
      });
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

    // Projectiles update
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const b = projectiles[i];
      b.x += b.vx;
      b.y += b.vy;
      b.life--;
      let remove = b.life <= 0;

      if (b.fromPlayer) {
        enemies.forEach((e) => {
          if (e.hp > 0 && b.x > e.x - b.radius && b.x < e.x + e.w + b.radius && b.y > e.y - b.radius && b.y < e.y + e.h + b.radius) {
            damageEnemy(e, b.damage, b.color);
            if (!b.pierce) remove = true;
          }
        });
        if (boss.active && !boss.defeated && b.x > boss.x - b.radius && b.x < boss.x + boss.w + b.radius && b.y > boss.y - b.radius && b.y < boss.y + boss.h + b.radius) {
          damageBoss(b.damage, b.color);
          remove = true;
        }
      } else {
        if (b.x > player.x && b.x < player.x + player.width && b.y > player.y && b.y < player.y + player.height) {
          damagePlayer(b.vx < 0 ? -4.5 : 4.5);
          remove = true;
        }
      }
      if (remove) projectiles.splice(i, 1);
    }

    // Update enemies with varied AI behaviors
    enemies.forEach((e) => {
      if (e.hp <= 0) return;
      if (e.hitFlash > 0) e.hitFlash--;

      if (e.ai === 'float' || e.ai === 'swoop' || e.ai === 'phase') {
        e.x += e.dir * e.speed;
        if (e.x > e.baseX + e.range) e.dir = -1;
        if (e.x < e.baseX - e.range) e.dir = 1;
        const amp = e.ai === 'swoop' ? 42 : 24;
        e.y = e.baseY + Math.sin(frames / (e.ai === 'swoop' ? 18 : 26) + e.id) * amp;
        if (e.ai === 'phase') e.phaseAlpha = 0.55 + 0.45 * Math.sin(frames / 22 + e.id);
      } else {
        // Ground AI
        if (e.ai === 'charge' && Math.abs(player.x - e.x) < 260 && Math.abs(player.y - e.y) < 110) {
          e.dir = player.x < e.x ? -1 : 1;
          e.x += e.dir * e.speed * 1.45;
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
        for (let pi = 0; pi < stage.platforms.length; pi++) {
          const p = stage.platforms[pi];
          if (e.x + e.w > p.x && e.x < p.x + p.w && ePrevBottom <= p.y + 12 && e.y + e.h >= p.y) {
            e.y = p.y - e.h;
            e.vy = 0;
            e.onGround = true;
            break;
          }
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

      // Enemy collision with Akari
      if (player.invulnFrames === 0 && player.x + player.width > e.x + 4 && player.x < e.x + e.w - 4 && player.y + player.height > e.y + 4 && player.y < e.y + e.h - 4) {
        damagePlayer(player.x < e.x ? -4.8 : 4.8);
      }
    });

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
      if (boss.attackTimer <= 0) {
        boss.attackAnimTimer = 28;
        const dx = player.x + player.width / 2 - (boss.x + boss.w / 2);
        const dy = player.y + player.height / 2 - (boss.y + boss.h / 2);
        const dist = Math.hypot(dx, dy) || 1;
        const shots = boss.isFinal && boss.phase === 2 ? [-0.22, 0, 0.22] : [0];
        shots.forEach((ang) => {
          const base = Math.atan2(dy, dx) + ang;
          const spd = boss.isFinal ? 4.8 : 4.1;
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
        });
        boss.attackTimer = boss.isFinal ? (boss.phase === 2 ? 78 : 96) : 108;
      }

      // Boss Dragon summon in Final Boss Phase 2
      if (boss.dragon) {
        const d = boss.dragon;
        d.x += d.dir * 3.1;
        if (d.x < boss.arenaMinX - 40) d.dir = 1;
        if (d.x > boss.arenaMaxX + 40) d.dir = -1;
        d.y = 108 + Math.sin(frames / 18) * 28;
        d.timer--;
        if (d.timer <= 0) {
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

    // Smooth camera lerp clamping cleanly to stage width
    const targetCamX = Math.max(0, Math.min(player.x - viewW * 0.34, Math.max(0, stage.length - viewW)));
    cameraX += (targetCamX - cameraX) * 0.1;

    particles.update();
    if (frames % 3 === 0) pushHud();
  };

  const render = () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const shake = particles.getShakeOffset();
    ctx.save();
    ctx.translate(shake.x, shake.y);

    // 1. Background & parallax
    envRenderer.drawBackground(ctx, stage, cameraX, viewW, frames);

    // 2. Stage platforms
    envRenderer.drawPlatforms(ctx, stage, cameraX, viewW);

    // 3. Checkpoint & Stage Gate
    envRenderer.drawCheckpoint(ctx, checkpoint, cameraX, viewW, frames);
    if (!boss.isFinal) {
      envRenderer.drawGate(ctx, stage.length - 96, 416, boss.defeated, cameraX, viewW, frames);
    }

    // 4. Gems (animated from fx atlas!)
    gems.forEach((g) => {
      if (g.collected) return;
      const gx = g.x - cameraX;
      if (gx < -30 || gx > viewW + 30) return;
      const bob = Math.sin(frames / 10 + g.id) * 4;
      drawAtlasCentered(ctx, 'fx', `gem_${g.color}`, Math.floor(frames / 6) + g.id, gx, g.y + bob, 22, false);
    });

    // 5. HP Potions
    potions.forEach((p) => {
      if (p.collected) return;
      const px = p.x - cameraX;
      if (px < -30 || px > viewW + 30) return;
      const bob = Math.sin(frames / 12 + p.id) * 4;
      ctx.save();
      ctx.shadowColor = '#4ade80';
      ctx.shadowBlur = 12;
      ctx.font = '22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🧪', px, p.y + bob);
      ctx.restore();
    });

    // 6. Prison Cages
    envRenderer.drawCages(ctx, cages, cameraX, viewW, frames, player);

    // 7. Monsters
    const enemyFlipMap = atlases.enemies?.flipDefault || {};
    enemies.forEach((e) => {
      if (e.hp <= 0) return;
      const ex = e.x - cameraX;
      if (ex < -80 || ex > viewW + 80) return;
      const groupName = e.type === 'toad' ? (e.onGround ? 'toad_idle' : 'toad_jump') : e.type;
      const cx = ex + e.w / 2;
      const groundY = e.y + e.h + 2;
      drawAtlasFrame(ctx, 'enemies', groupName, Math.floor(frames / 5) + e.id, cx, groundY, e.renderH, e.dir < 0, {
        flipDefault: Boolean(enemyFlipMap[groupName]),
        alpha: e.hitFlash > 0 ? 0.5 : e.phaseAlpha,
        smooth: false,
      });

      // Tiny enemy HP bar if damaged
      if (e.hp < e.maxHp) {
        const bw = 34;
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(cx - bw / 2, e.y - 10, bw, 4);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(cx - bw / 2, e.y - 10, (e.hp / e.maxHp) * bw, 4);
      }
    });

    // 8. Boss & Dragon
    if (boss.active && !boss.defeated) {
      const bcx = boss.x - cameraX + boss.w / 2;
      const bgy = boss.y + boss.h + 4;
      const bGroup = boss.attackAnimTimer > 0 && boss.attackAnim ? boss.attackAnim : boss.anim;
      const facingLeft = player.x + player.width / 2 < boss.x + boss.w / 2;
      drawAtlasFrame(ctx, 'enemies', bGroup, Math.floor(frames / 6), bcx, bgy, boss.renderH, facingLeft, {
        flipDefault: Boolean(enemyFlipMap[bGroup]),
        alpha: boss.hitFlash > 0 ? 0.55 : 1,
        smooth: false,
      });

      if (boss.dragon) {
        const d = boss.dragon;
        drawAtlasFrame(ctx, 'enemies', 'dragon_breath', Math.floor(frames / 6), d.x - cameraX + 40, d.y + 56, 72, d.dir < 0, {
          flipDefault: Boolean(enemyFlipMap.dragon_breath),
          smooth: false,
        });
      }
    }

    // 9. Companions trail (grounded strictly on solid stage platforms!)
    const nearEnemy =
      enemies.some((e) => e.hp > 0 && Math.abs(e.x - player.x) < 165) ||
      (boss.active && !boss.defeated && Math.abs(boss.x - player.x) < 250);
    drawCompanions(ctx, getActiveRescues(), player, stage.platforms, cameraX, frames, nearEnemy);

    // 10. Akari (always drawn in front with unmistakable hero spotlight ring & ▼ pointer!)
    const akariCx = player.x - cameraX + player.width / 2;
    const akariGy = player.y + player.height + 2;
    const heroPulse = 0.5 + 0.5 * Math.sin(frames / 9);

    ctx.save();
    ctx.fillStyle = 'rgba(255, 59, 107, 0.28)';
    ctx.beginPath();
    ctx.ellipse(akariCx, akariGy - 1, 22 + heroPulse * 3, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 209, 59, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(akariCx, akariGy - 1, 18 + heroPulse * 2, 4.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const isBlink = player.invulnFrames > 0 && player.invulnFrames % 6 < 3;
    const isFinalVictory = ended && boss.defeated && boss.isFinal;
    {
      let state = 'idle';
      if (isFinalVictory) {
        state = 'victory';
      } else {
        if (Math.abs(player.vx) > 0.4 || !player.isGrounded || player.attackAnimFrames > 0) {
          player.poseMode = null;
        }
        if (player.poseMode && player.poseTimer > 0) {
          state = player.poseMode;
          player.poseTimer--;
          if (player.poseTimer <= 0) player.poseMode = null;
        } else if (player.attackAnimFrames > 0) {
          state = 'attack';
        } else if (!player.isGrounded) {
          state = 'jump';
        } else if (Math.abs(player.vx) > 0.4) {
          state = 'running';
        }
      }
      const animIdx =
        state === 'victory' || state === 'hurt'
          ? Math.floor((frames - (player.poseStartFrame || 0)) / (state === 'victory' ? 14 : 8))
          : Math.floor(frames / (state === 'attack' ? 3 : 5));
      const akariDrawH = state === 'victory' ? 104 : 76;
      drawAtlasFrame(
        ctx,
        'akari',
        state,
        animIdx,
        akariCx,
        akariGy,
        akariDrawH,
        player.facingLeft,
        { flipDefault: false, smooth: false, alpha: isBlink ? 0.48 : 1 }
      );
    }

    // Crisp floating ▼ hero marker above Akari's head (hidden during Final Victory celebration)
    if (!isFinalVictory) {
      const arrowY = akariGy - 86 + Math.sin(frames / 8) * 3;
      ctx.save();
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
      ctx.restore();
    }

    // Water Shield aura bubble
    if (player.shieldTimer > 0 && !isFinalVictory) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.65 + 0.25 * Math.sin(frames / 6);
      ctx.beginPath();
      ctx.arc(player.x - cameraX + player.width / 2, player.y + player.height / 2, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 11. Projectiles
    projectiles.forEach((b) => {
      const bx = b.x - cameraX;
      if (bx < -40 || bx > viewW + 40) return;
      if (b.fx === 'slash_h' || b.fx === 'fireball' || b.fx === 'fire_ball') {
        const ang = Math.atan2(b.vy, b.vx);
        drawAtlasCentered(ctx, 'fx', b.fx === 'fireball' ? 'fire_ball' : b.fx, Math.floor(frames / 4), bx, b.y, b.radius * 2.2, false, ang);
      } else {
        ctx.save();
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(bx, b.y, b.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    });

    // 12. Particles, FX animations, floating texts
    particles.draw(ctx, cameraX);

    // 13. Rescue cutscene overlay
    drawRescueCutscene(ctx, cutscene, viewW, VIEW_H, frames);

    ctx.restore();
  };

  renderNow = render;
  // Fixed-timestep delta-time accumulator loop (consistent physics on 60/90/120Hz phones!)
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
    if (cutscene.active) {
      if (isInsideCutsceneDismiss(e.clientX, e.clientY, canvas)) {
        cutscene.active = false;
        synth.playSfx('unlock');
      }
    }
  };

  const ro = typeof ResizeObserver !== 'undefined' && canvas.parentElement
    ? new ResizeObserver(() => resizeCanvas())
    : null;
  if (ro) ro.observe(canvas.parentElement);

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', resizeCanvas);
  render();
  rafId = requestAnimationFrame(loop);

  return {
    destroy() {
      cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', resizeCanvas);
      window.removeEventListener('orientationchange', resizeCanvas);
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
