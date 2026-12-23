const { InputType } = require('scratch-vm/src/compiler/enums');
const { numericParameters } = require('./analysis');
const quote = JSON.stringify;
function literal(value) {
  if (Array.isArray(value)) return '[' + value.map(literal).join(', ') + ']';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return Number.isNaN(value) ? 'NAN' : value > 0 ? 'INF' : '-INF';
    if (Object.is(value, -0)) return '-0.0';
    // Godot can parse long decimal tokens one ULP away from the Scratch JS
    // double. Preserve the actual payload for high-magnitude numeric data.
    if (Math.abs(value) >= 1e15) {
      const bytes = Buffer.alloc(8);
      bytes.writeDoubleLE(value);
      return `exact_float("${bytes.toString('hex')}")`;
    }
    return /[.e]/.test(String(value)) ? String(value) : value + '.0';
  }
  if (typeof value === 'boolean' || typeof value === 'string') return quote(value);
  throw Error('Invalid literal');
}

// Prefix all user symbols so a name can never shadow an engine member or keyword.
function symbols() {
  const used = new Set();
  return (prefix, label) => {
    const stem =
      prefix +
      label
        .replace(/%[sbn]/g, '')
        .trim()
        .replace(/[^\p{L}\p{N}_]+/gu, '_')
        .toLowerCase();
    let result = stem;
    for (let n = 2; used.has(result); n++) result = stem + '_' + n;
    used.add(result);
    return result;
  };
}
function bindings(target) {
  const name = symbols();
  return new Map(target.vars.map((v) => [v.id, name(v.type === 'list' ? 'list_' : 'v_', v.name)]));
}

function actor(t, locals, globals, errors, profile, probe = false, kernels = new Map()) {
  const lines = ['extends "res://actor.gd"', ''];
  const name = symbols();
  const procs = new Map(t.procedures.map((p) => [p.variant, { ...p, fn: name('proc_', p.name) }]));
  const flags = [],
    keyHats = [],
    clickHats = [];
  const signatures = profile.numericParameters ? numericParameters(t) : new Map();
  let params, current, owner;
  function error(opcode, reason = 'Unsupported TurboWarp IR') {
    errors.push({ target: t.name, block: current, opcode, reason });
    return 'null';
  }
  function ref(v) {
    const global = v.scope === 'stage';
    const ident = (global ? globals : locals).get(v.id);
    if (!ident) return error(v.name, 'Unbound variable');
    return (global ? 'stage.' : '') + ident;
  }
  function expr(node) {
    const { opcode: op, inputs: a } = node;
    const infix = {
      'op.add': '+',
      'op.subtract': '-',
      'op.multiply': '*',
      'op.divide': '/',
      'op.and': 'and',
      'op.or': 'or',
      'op.join': '+',
    };
    if (Object.hasOwn(infix, op)) return `(${expr(a.left)} ${infix[op]} ${expr(a.right)})`;
    const cmp = { 'op.less': '<', 'op.greater': '>', 'op.equals': '==' };
    if (Object.hasOwn(cmp, op)) return `compare(${expr(a.left)}, ${expr(a.right)}) ${cmp[op]} 0`;
    const fn = {
      'op.round': 'scratch_round',
      'op.abs': 'absf',
      'op.floor': 'floorf',
      'op.ceiling': 'ceilf',
      'op.sqrt': 'sqrt',
    };
    if (Object.hasOwn(fn, op)) return `${fn[op]}(${expr(a.value)})`;
    switch (op) {
      case 'constant':
        return literal(a.value);
      case 'var.get':
        return ref(a.variable);
      case 'procedures.argument':
        return params[a.index] ?? error(op, 'Missing argument');
      case 'cast.toNumber':
        if (
          a.target.opcode === 'procedures.argument' &&
          signatures.get(owner.variant)?.[a.target.inputs.index]
        )
          return expr(a.target);
        return `number(${expr(a.target)})`;
      case 'cast.toString':
        return `text_of(${expr(a.target)})`;
      case 'cast.toBoolean':
        return `truth(${expr(a.target)})`;
      case 'op.random':
        return `scratch_random(${expr(a.low)}, ${expr(a.high)}, ${a.useInts}, ${a.useFloats})`;
      case 'op.mod':
        return `scratch_mod(${expr(a.left)}, ${expr(a.right)})`;
      case 'op.not':
        return `(not (${expr(a.operand)}))`;
      case 'op.length':
        return `float(${expr(a.string)}.length())`;
      case 'op.contains':
        return `(${expr(a.contains)}.to_lower() in ${expr(a.string)}.to_lower())`;
      case 'list.get':
        return `list_get(${ref(a.list)}, ${expr(a.index)})`;
      case 'list.length':
        return `float(${ref(a.list)}.size())`;
      case 'list.indexOf':
        return `float(list_find(${ref(a.list)}, ${expr(a.item)}))`;
      case 'list.contains':
        return `(list_find(${ref(a.list)}, ${expr(a.item)}) > 0)`;
      case 'motion.x':
        return 'scratch_x';
      case 'motion.y':
        return 'scratch_y';
      case 'motion.direction':
        return 'heading';
      case 'mouse.x':
        return '(get_viewport().get_mouse_position().x - 240.0)';
      case 'mouse.y':
        return '(180.0 - get_viewport().get_mouse_position().y)';
      case 'mouse.down':
        return 'Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT)';
      case 'keyboard.pressed':
        return 'key_pressed(' + expr(a.key) + ')';
      case 'timer.get':
        return '(float(clock.frame - clock.timer_start) / Engine.physics_ticks_per_second)';
      case 'looks.size':
        return 'size_percent';
      case 'looks.costumeNumber':
      case 'looks.backdropNumber':
        return 'float(costume + 1)';
      case 'looks.costumeName':
      case 'looks.backdropName':
        return 'outfits[costume][4]';
      default:
        return error(a.opcode || op);
    }
  }
  function stack(blocks, depth = 1) {
    const indent = '    '.repeat(depth);
    const emit = (s) => lines.push(indent + s);
    if (!blocks.length) emit('pass');
    for (const b of blocks) {
      current = b.blockId;
      const a = b.inputs;
      switch (b.opcode) {
        case 'control.if':
          emit(`if ${expr(a.condition)}:`);
          stack(a.whenTrue.blocks, depth + 1);
          if (a.whenFalse.blocks.length) {
            emit('else:');
            stack(a.whenFalse.blocks, depth + 1);
          }
          break;
        case 'control.repeat':
        case 'control.while': {
          if (b.opcode === 'control.repeat') {
            const n = a.times;
            const direct =
              profile.literalRepeat &&
              n.opcode === 'constant' &&
              (n.type & ~InputType.NUMBER_WHOLE) === 0 &&
              Number.isSafeInteger(n.inputs.value);
            const count = direct ? String(n.inputs.value) : `int(scratch_round(${expr(n)}))`;
            emit(`for _i${depth} in range(${count}):`);
          } else {
            if (!b.yields || a.warpTimer)
              error(b.opcode, 'Unbounded warp loop needs a scheduler budget');
            emit(`while ${expr(a.condition)}:`);
          }
          stack(a.do.blocks, depth + 1);
          if (b.yields) emit('    await clock.tick');
          break;
        }
        case 'control.wait':
          emit(`await clock.wait_seconds(${expr(a.seconds)})`);
          break;
        case 'control.waitUntil':
          emit(`while not (${expr(a.condition)}):`);
          emit('    await clock.tick');
          break;
        case 'control.stopScript':
          if (owner.variant) error(b.opcode, 'Stopping a caller from a procedure is unsupported');
          else emit('return');
          break;
        case 'procedures.call': {
          const p = procs.get(a.variant);
          if (!p) {
            error(b.opcode, 'Missing ' + a.variant);
            break;
          }
          if (b.yields) error(b.opcode, 'Recursive non-warp call');
          emit(`${p.yields ? 'await ' : ''}${p.fn}(${a.arguments.map(expr).join(', ')})`);
          break;
        }
        case 'var.set':
          emit(`${ref(a.variable)} = ${expr(a.value)}`);
          break;
        case 'list.add':
          emit(`${ref(a.list)}.append(${expr(a.item)})`);
          break;
        case 'list.deleteAll':
          emit(`${ref(a.list)}.clear()`);
          break;
        case 'list.delete':
          emit(`list_delete(${ref(a.list)}, ${expr(a.index)})`);
          break;
        case 'list.replace':
          emit(`list_replace(${ref(a.list)}, ${expr(a.index)}, ${expr(a.item)})`);
          break;
        case 'motion.changeX':
          emit(`scratch_x += ${expr(a.dx)}`);
          break;
        case 'motion.changeY':
          emit(`scratch_y += ${expr(a.dy)}`);
          break;
        case 'motion.setXY':
        case 'motion.setX':
        case 'motion.setY':
          if (a.x && a.y) emit(`set_xy(${expr(a.x)}, ${expr(a.y)})`);
          else if (a.x) emit(`scratch_x = ${expr(a.x)}`);
          else emit(`scratch_y = ${expr(a.y)}`);
          break;
        case 'motion.step':
          emit(`move_steps(${expr(a.steps)})`);
          break;
        case 'motion.setDirection':
          emit(`turn_to(${expr(a.direction)})`);
          break;
        case 'motion.ifOnEdgeBounce':
          emit('bounce_at_edge()');
          break;
        case 'looks.goToFront':
        case 'looks.goToBack':
          emit(`clock.move_layer(self, ${b.opcode === 'looks.goToFront'})`);
          break;
        case 'compat': {
          // Explicitly lower selected TW compatibility nodes; never execute JS.
          const inputs = a.inputs;
          if (a.opcode === 'motion_goto') emit(`go_to_target(${expr(inputs.TO)})`);
          else if (a.opcode === 'motion_pointtowards')
            emit(`point_towards(${expr(inputs.TOWARDS)})`);
          else if (a.opcode === 'sound_play' || a.opcode === 'sound_playuntildone')
            emit(
              `${a.opcode === 'sound_playuntildone' ? 'await ' : ''}play_sound(${expr(inputs.SOUND_MENU)}, ${a.opcode === 'sound_playuntildone'})`,
            );
          else error(a.opcode, 'Unsupported TW compatibility operation');
          break;
        }
        case 'motion.setRotationStyle':
          emit(`style = ${literal(a.style)}`);
          break;
        case 'timer.reset':
          emit('clock.timer_start = clock.frame');
          break;
        case 'looks.setEffect':
        case 'looks.changeEffect':
          emit(
            `set_effect(${literal(a.effect)}, ${expr(a.value)}, ${b.opcode === 'looks.changeEffect'})`,
          );
          break;
        case 'looks.clearEffects':
          emit('clear_effects()');
          break;
        case 'pen.clear':
          emit('pen_clear()');
          break;
        case 'pen.down':
          emit('pen_down()');
          break;
        case 'pen.up':
          emit('pen_up()');
          break;
        case 'pen.setSize':
        case 'pen.changeSize':
          emit(`pen_size(${expr(a.size)}, ${b.opcode === 'pen.changeSize'})`);
          break;
        case 'pen.setColor':
          emit(`pen_color(${expr(a.color)})`);
          break;
        case 'pen.setParam':
        case 'pen.changeParam':
          emit(`pen_param(${expr(a.param)}, ${expr(a.value)}, ${b.opcode === 'pen.changeParam'})`);
          break;
        case 'pen.legacyChangeHue':
        case 'pen_setPenHueToNumber':
          emit(`pen_legacy(${expr(a.hue)}, true, ${b.opcode === 'pen.legacyChangeHue'})`);
          break;
        case 'pen.legacyChangeShade':
        case 'pen.legacySetShade':
          emit(`pen_legacy(${expr(a.shade)}, false, ${b.opcode === 'pen.legacyChangeShade'})`);
          break;
        case 'pen.stamp':
          emit('pen_stamp()');
          break;
        case 'looks.say':
          emit('say_message(' + expr(a.message) + ')');
          break;
        case 'looks.show':
          emit('show()');
          break;
        case 'looks.hide':
          emit('hide()');
          break;
        case 'looks.setSize':
          emit(`size_percent = ${expr(a.size)}`);
          break;
        case 'looks.changeSize':
          emit(`size_percent += ${expr(a.size)}`);
          break;
        case 'looks.nextCostume':
          emit('costume = (costume + 1) % outfits.size()');
          break;
        case 'looks.switchCostume':
          emit(`switch_costume(${expr(a.costume)})`);
          break;
        default:
          error(a.opcode || b.opcode);
      }
    }
  }

  for (const v of t.vars)
    lines.push(
      `var ${locals.get(v.id)}: ${v.type === 'list' ? 'Array' : 'Variant'} = ${literal(v.value)}`,
    );
  const outfits = t.costumes.map(
    (c, i) =>
      `[preload("res://${c.file}"), ${literal(c.rotationCenterX ?? 0)}, ${literal(c.rotationCenterY ?? 0)}, ${literal(c.bitmapResolution || 1)}, ${literal(c.name)}]`,
  );
  lines.push(
    '',
    'func initialize() -> void:',
    `    scratch_name = ${literal(t.name)}`,
    `    setup(${[t.x, t.y, t.direction, t.size, t.rotationStyle || 'all around', t.visible].map(literal).join(', ')}, [${outfits.join(', ')}], ${t.currentCostume})`,
  );
  if (t.sounds?.length) {
    lines.push(
      `    audio_library = [${t.sounds.map((s) => `[${literal(s.name)}, preload("res://${s.file}")]`).join(', ')}]`,
    );
    lines.push(`    sound_volume = ${literal(t.volume ?? 100)}`);
  }
  const vars = t.vars.map((v) => quote(v.id) + ': ' + locals.get(v.id));
  lines.push(
    '',
    'func snapshot() -> Dictionary:',
    `    return {"x": scratch_x, "y": scratch_y, "variables": {${vars.join(', ')}}}`,
  );
  if (probe) {
    lines.push(
      '',
      'func restore_snapshot(state: Dictionary) -> void:',
      '    scratch_x = state["x"]',
      '    scratch_y = state["y"]',
    );
    for (const v of t.vars) {
      const value = 'state["variables"][' + quote(v.id) + ']';
      lines.push(
        '    ' +
          locals.get(v.id) +
          ' = ' +
          (v.type === 'list' ? value + '.duplicate(true)' : value),
      );
    }
    lines.push('', 'func invoke_procedure(variant: String, args: Array) -> void:');
    for (const p of procs.values()) {
      if (p.yields) continue;
      lines.push(
        '    if variant == ' + quote(p.variant) + ':',
        '        ' + p.fn + '(' + p.args.map((_, i) => 'args[' + i + ']').join(', ') + ')',
        '        return',
      );
    }
    lines.push('    push_error("Unknown synchronous procedure: " + variant)');
  }
  for (const s of [...t.scripts, ...procs.values()]) {
    owner = s;
    current = s.id;
    let fn = s.fn;
    if (!s.variant) {
      if (s.event === 'event_whenflagclicked') {
        fn = name('on_', 'green_flag');
        flags.push(fn);
      } else if (s.event === 'event_whenkeypressed') {
        fn = name('on_key_', s.key || 'any');
        keyHats.push([s.key || 'any', fn]);
      } else if (s.event === 'event_whenthisspriteclicked') {
        fn = name('on_', 'clicked');
        clickHats.push(fn);
      } else {
        error(s.event, 'Unsupported entry point');
        fn = name('on_', 'unsupported');
      }
    }
    const argName = symbols();
    params = s.args.map((a) => argName('arg_', a));
    lines.push(
      '',
      `func ${fn}(${params.map((p, i) => p + (signatures.get(s.variant)?.[i] ? ': float' : ': Variant')).join(', ')}) -> void:`,
    );
    const capture = (kind) =>
      lines.push(
        '    clock.capture(' +
          [quote(kind), quote(s.variant || s.id), '[' + params.join(', ') + ']'].join(', ') +
          ')',
      );
    if (probe && s.variant) capture('enter');
    const kernel = kernels.get(s.variant);
    if (kernel) {
      const address = (slot) =>
        slot.field
          ? { x: 'scratch_x', y: 'scratch_y', direction: 'heading' }[slot.field]
          : ref(slot.variable);
      lines.push(
        `    var _hot_result: Array = clock.hot_kernels.Execute(${kernel.id}, [${kernel.slots.map(address).join(', ')}], [${params.join(', ')}])`,
        `    if _hot_result.size() == ${kernel.writes.length}:`,
        ...kernel.writes.map((slot, i) => `        ${address(slot)} = _hot_result[${i}]`),
        '        clock.hot_hits += 1',
      );
      if (probe) {
        capture('exit');
        lines[lines.length - 1] = '    ' + lines[lines.length - 1];
      }
      lines.push('        return', '    clock.hot_fallbacks += 1');
    }
    stack(s.body);
    if (probe) capture(s.variant ? 'exit' : 'done');
  }
  lines.push(
    '',
    'func green_flag() -> void:',
    ...(flags.length ? flags.map((f) => '    ' + f + '()') : ['    pass']),
    '',
  );
  lines.push('func key_hat(key: String) -> void:');
  for (const [key, fn] of keyHats)
    lines.push(`    if key == ${literal(key)} or ${literal(key)} == "any":`, `        ${fn}()`);
  if (!keyHats.length) lines.push('    pass');
  lines.push(
    '',
    'func click_hat() -> void:',
    ...(clickHats.length ? clickHats.map((fn) => '    ' + fn + '()') : ['    pass']),
    '',
  );
  return lines.join('\n');
}
module.exports = { actor, bindings, symbols };
