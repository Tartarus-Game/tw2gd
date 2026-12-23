extends Sprite2D
const Collision = preload("res://collision.gd")
const sMath = preload("res://s_math.gd")
@export var scratch_assets: Resource
var outfit_is_svg := false
var collision_images := {}
var collision_matrix_cache := PackedFloat32Array()
var collision_inverse_cache := PackedFloat32Array()

func collision_image() -> Image:
	if not texture: return null
	var key:=texture.get_instance_id()
	if not collision_images.has(key): collision_images[key]=texture.get_image()
	return collision_images[key]

var stage
var clock
var is_clone := false
var edge_states := {}
var _moving_pair := false
var _setup_complete := false
var scratch_x: float:
	set(value):
		if _setup_complete and not _moving_pair and self==stage: return
		if _setup_complete and not _moving_pair and clock.renderer_semantics and clock.renderer_fencing:
			value=fenced_position(value,scratch_y)[0]
		if pen_is_down and not _moving_pair:
			var previous := Vector2(scratch_x, scratch_y)
			scratch_x = value
			pen_move(previous)
		else:
			scratch_x = value
			if clock and visible:
				clock.mark_redraw()
var scratch_y: float:
	set(value):
		if _setup_complete and not _moving_pair and self==stage: return
		if _setup_complete and not _moving_pair and clock.renderer_semantics and clock.renderer_fencing:
			value=fenced_position(scratch_x,value)[1]
		if pen_is_down and not _moving_pair:
			var previous := Vector2(scratch_x, scratch_y)
			scratch_y = value
			pen_move(previous)
		else:
			scratch_y = value
			if clock and visible:
				clock.mark_redraw()
var heading: float:
	set(value):
		heading=value
		if _setup_complete and visible: clock.mark_redraw()
var size_percent: float:
	set(value):
		size_percent=value
		if _setup_complete and visible: clock.mark_redraw()
var style: String:
	set(value):
		style=value
		if _setup_complete and visible: clock.mark_redraw()
var outfits: Array
var costume: int:
	set(value):
		costume=value
		if _setup_complete and visible: clock.mark_redraw()

func setup(x: float, y: float, direction: float, percent: float, mode: String, shown: bool, images: Array, current: int) -> void:
	clock = get_parent()
	stage = clock.get_child(0)
	scratch_x = x
	scratch_y = y
	heading = direction
	size_percent = percent
	style = mode
	visible = shown
	outfits = images
	costume = current
	refresh()
	_setup_complete=true

func refresh() -> void:
	position = Vector2(clock.stage_width/2.0 + scratch_x, clock.stage_height/2.0 - scratch_y)
	if has_node("Speech"):
		get_node("Speech").global_position = position + Vector2(15, -40)
	rotation_degrees = heading - 90.0 if style == "all around" else 0.0
	flip_h = style == "left-right" and heading < 0
	if outfits.is_empty():
		return
	var outfit: Array = outfits[costume]
	outfit_is_svg = outfit[5] if outfit.size()>5 else false
	texture = outfit[0]
	offset = texture.get_size() * 0.5 - Vector2(outfit[1], outfit[2])
	if flip_h:
		offset.x *= -1
	scale = Vector2.ONE * size_percent / (100.0 * outfit[3])
	if material is ShaderMaterial:
		material.set_shader_parameter("logical_skin_size", texture.get_size() / float(outfit[3]))

func move_steps(distance: float) -> void:
	var radians := deg_to_rad(90.0 - heading)
	set_xy(scratch_x + cos(radians) * distance, scratch_y + sin(radians) * distance)

func turn_to(angle: float) -> void:
	if is_finite(angle):
		heading = fposmod(angle + 179.0, 360.0) - 179.0

func switch_costume(value: Variant) -> void:
	if outfits.is_empty():
		return
	if not (value is int or value is float):
		var label:=text_of(value)
		for i in outfits.size():
			if outfits[i][4] == label:
				costume = i
				return
		if value == "next costume" or value == "previous costume":
			costume = posmod(costume + (1 if value == "next costume" else -1), outfits.size())
			return
		if is_nan(raw_number(value)) or (value is String and value.strip_edges().is_empty()):
			return
	var index:=scratch_round(raw_number(value)-1)
	if not is_finite(index):
		index=0
	costume=int(fposmod(index,float(outfits.size())))

# JavaScript Number conversion used by the pinned TurboWarp VM. Keep raw NaN
# for comparisons; arithmetic casts alone replace it with zero.
static func raw_number(value: Variant) -> float:
	return sMath.raw_number(value)

static func number(value: Variant) -> float:
	return sMath.number(value)

static func truth(value: Variant) -> bool:
	return sMath.truth(value)

static func text_of(value: Variant) -> String:
	return sMath.text(value)

static func not_actually_zero(value: Variant) -> bool:
	return sMath.not_actually_zero(value)

static func compare(a: Variant, b: Variant) -> int:
	return sMath.compare(a, b)

static func scratch_round(value: float) -> float:
	return sMath.round_value(value)

func list_index(items: Array,index: Variant) -> int:
	return list_position(items.size(),index)

func list_get(items: Array, index: Variant) -> Variant:
	var i := list_index(items, index)
	return items[i] if i >= 0 else ""

func list_delete(items: Array, index: Variant) -> void:
	if index is String and index == "all":
		items.clear()
		return
	var i := list_index(items, index)
	if i >= 0:
		items.remove_at(i)

func list_replace(items: Array, index: Variant, value: Variant) -> void:
	var i := list_index(items, index)
	if i >= 0:
		items[i] = value

static func list_find(items: Array, value: Variant) -> int:
	for i in items.size():
		if compare(items[i], value) == 0:
			return i + 1
	return 0

func set_xy(x: float, y: float) -> void:
	if _setup_complete and self==stage: return
	if _setup_complete and clock.renderer_semantics and clock.renderer_fencing:
		var position_values:=fenced_position(x,y)
		x=position_values[0];y=position_values[1]
	var previous := Vector2(scratch_x, scratch_y)
	_moving_pair = true
	scratch_x = x
	scratch_y = y
	_moving_pair = false
	if pen_is_down: pen_move(previous)

func fenced_position(x: float,y: float) -> Array:
	if not texture or size_percent==0: return [x,y]
	refresh()
	collision_matrix_cache=Collision.matrix(self)
	var aabb:=Collision.raw_bounds(self)
	var inset:=floorf(minf(aabb[2]-aabb[0],aabb[3]-aabb[1])/2)
	var sx: float=clock.stage_width/2.0-minf(15,inset)
	var sy: float=clock.stage_height/2.0-minf(15,inset)
	var old_x:=scratch_x if clock.high_quality else scratch_round(scratch_x)
	var old_y:=scratch_y if clock.high_quality else scratch_round(scratch_y)
	var dx:=x-old_x
	var dy:=y-old_y
	if aabb[2]+dx < -sx: x=ceilf(old_x-(sx+aabb[2]))
	elif aabb[0]+dx > sx: x=floorf(old_x+(sx-aabb[0]))
	if aabb[3]+dy < -sy: y=ceilf(old_y-(sy+aabb[3]))
	elif aabb[1]+dy > sy: y=floorf(old_y+(sy-aabb[1]))
	return [x,y]

func set_sprite_size(value: float) -> void:
	if self==stage: return
	if clock.renderer_semantics and not outfits.is_empty():
		var outfit:Array=outfits[costume]
		var width:float=outfit[0].get_width()/float(outfit[3])
		var height:float=outfit[0].get_height()/float(outfit[3])
		if width>0 and height>0:
			var minimum:=minf(1,maxf(5/width,5/height)) if clock.renderer_fencing else 0.0
			var maximum:=minf(1.5*clock.stage_width/width,1.5*clock.stage_height/height) if clock.renderer_fencing else INF
			value=clampf(value/100,minimum,maximum)*100
	size_percent=value

func set_sprite_visible(value: bool) -> void:
	if self==stage: return
	visible=value
	if value: clock.mark_redraw()

func key_pressed(key: Variant) -> bool:
	var key_name := text_of(key).to_lower()
	if clock.replay_enabled:
		return not clock.replay_keys.is_empty() if key_name=="any" else clock.replay_keys.has(key_name)
	var special := {"up arrow": KEY_UP, "down arrow": KEY_DOWN, "left arrow": KEY_LEFT, "right arrow": KEY_RIGHT, "space": KEY_SPACE, "enter": KEY_ENTER}
	if key_name == "any":
		return not clock.keys_down.is_empty()
	if clock.INPUT_ACTIONS.has(key_name):
		return clock.action_pressed(clock.INPUT_ACTIONS[key_name],key_name)
	if special.has(key_name):
		return Input.is_key_pressed(special[key_name])
	return key_name.length() == 1 and Input.is_key_pressed(key_name.to_upper().unicode_at(0))

var speech_usage := 0
var speech_kind := "say"

func say_message(message: Variant, kind := "say") -> int:
	speech_usage += 1
	speech_kind = kind
	var label := get_node_or_null("Speech") as Label
	if not label:
		label = Label.new()
		label.name = "Speech"
		label.top_level = true
		label.add_theme_color_override("font_color", Color.WHITE)
		label.add_theme_color_override("font_outline_color", Color.BLACK)
		label.add_theme_constant_override("outline_size", 5)
		add_child(label)
	label.text = text_of(message)
	if "--trace-say" in OS.get_cmdline_user_args():
		print("TW2GD_SAY ", JSON.stringify(label.text))
	if "--trace-speech" in OS.get_cmdline_user_args():
		print("TW2GD_SPEECH ",JSON.stringify([kind,label.text]))
	return speech_usage

func clear_speech(usage: int) -> void:
	if usage == speech_usage:
		speech_usage+=1
		var label=get_node_or_null("Speech")
		if label: label.text=""

# Visual state is per actor, while the pen surface is shared by the whole stage.
var effects := {"color": 0.0, "fisheye": 0.0, "whirl": 0.0, "pixelate": 0.0, "mosaic": 0.0, "brightness": 0.0, "ghost": 0.0}
const EFFECT_SHADER = preload("res://effects.gdshader")

func set_effect(effect: String, value: float, relative := false) -> void:
	if not effects.has(effect):
		return
	effects[effect] = (effects[effect] if relative else 0.0) + value
	if effect == "ghost":
		effects[effect] = clampf(effects[effect],0.0,100.0)
	elif effect == "brightness":
		effects[effect] = clampf(effects[effect],-100.0,100.0)
	if not material:
		var shader_material := ShaderMaterial.new()
		shader_material.shader = EFFECT_SHADER
		material = shader_material
		refresh()
	material.set_shader_parameter("hue_shift" if effect == "color" else effect, effects[effect])
	if visible and clock: clock.mark_redraw()

func clear_effects() -> void:
	for effect in effects:
		effects[effect] = 0.0
	material = null
	if visible and clock: clock.mark_redraw()

var pen_is_down := false
var pen_diameter := 1.0
var pen_params := {"color": 66.66, "saturation": 100.0, "brightness": 100.0, "transparency": 0.0}
var pen_shade := 50.0
var pen_ink := Color.BLUE

# Keep color arithmetic in scalar doubles until quantization. Godot Color's
# float32 channels otherwise accumulate hue drift across legacy changes.
static func hsv_bytes(hue: float, saturation: float, value: float) -> Array:
	var h := hue
	if h < 0.0 or h >= 360.0:
		h = fposmod(h, 360.0)
	var sector := floori(h / 60.0)
	var f := h / 60.0 - sector
	var p := value * (1.0 - saturation)
	var q := value * (1.0 - saturation * f)
	var t := value * (1.0 - saturation * (1.0 - f))
	var combinations := [[value,t,p],[q,value,p],[p,value,t],[p,q,value],[t,p,value],[value,p,q]]
	var rgb: Array = combinations[posmod(sector,6)]
	return [floori(rgb[0]*255.0), floori(rgb[1]*255.0), floori(rgb[2]*255.0)]

func set_hsv_from_bytes(rgb: Array) -> void:
	var r: float = rgb[0]/255.0
	var g: float = rgb[1]/255.0
	var b: float = rgb[2]/255.0
	var lo := minf(minf(r,g),b)
	var hi := maxf(maxf(r,g),b)
	var hue := 0.0
	var saturation := 0.0
	if lo != hi:
		var offset := 3.0 if r == lo else (5.0 if g == lo else 1.0)
		var difference := g-b if r == lo else (b-r if g == lo else r-g)
		hue = (offset - difference/(hi-lo))*60.0
		if hue == 360.0:
			hue = 0.0
		saturation = (hi-lo)/hi
	pen_params.color = 100.0*hue/360.0
	pen_params.saturation = 100.0*saturation
	pen_params.brightness = 100.0*hi

func update_pen_color() -> void:
	var rgb := hsv_bytes(float(pen_params.color)*360.0/100.0,
		float(pen_params.saturation)/100.0, float(pen_params.brightness)/100.0)
	pen_ink = Color(rgb[0]/255.0, rgb[1]/255.0, rgb[2]/255.0,
		1.0 - float(pen_params.transparency)/100.0)

func pen_move(previous: Vector2) -> void:
	if clock and visible:
		clock.mark_redraw()
	if pen_is_down:
		clock.mark_redraw(true)
		clock.get_pen().stroke(previous * Vector2(1,-1), Vector2(scratch_x,-scratch_y), pen_diameter, pen_ink)

func pen_down() -> void:
	pen_is_down = true
	pen_move(Vector2(scratch_x, scratch_y))

func pen_up() -> void:
	pen_is_down = false

func pen_clear() -> void:
	clock.get_pen().clear_ink()
	clock.mark_redraw(true)

func pen_size(value: float, relative := false) -> void:
	pen_diameter = clampf(value + (pen_diameter if relative else 0.0), 1.0, 1200.0)

func pen_param(param: String, value: float, relative := false) -> void:
	if not pen_params.has(param):
		return
	var amount: float = value + (float(pen_params[param]) if relative else 0.0)
	pen_params[param] = fposmod(amount, 101.0) if param == "color" else clampf(amount, 0.0, 100.0)
	update_pen_color()

func pen_color(value: Variant) -> void:
	var rgb: Array
	if value is String and value.begins_with("#"):
		var color := Color.from_string(value, Color.BLACK)
		rgb = [roundi(color.r*255.0), roundi(color.g*255.0), roundi(color.b*255.0)]
		pen_params.transparency = 0.0
	else:
		var bits := int(number(value)) & 0xffffffff
		var alpha := (bits >> 24) & 255
		rgb = [(bits >> 16) & 255, (bits >> 8) & 255, bits & 255]
		pen_params.transparency = 100.0 * (1.0 - float(alpha if alpha > 0 else 255)/255.0)
	set_hsv_from_bytes(rgb)
	pen_shade = float(pen_params.brightness) / 2.0
	update_pen_color()

func pen_legacy(value: float, hue: bool, relative: bool) -> void:
	if hue:
		pen_param("color", value / 2.0, relative)
		if not relative:
			pen_params.transparency = 0.0
	else:
		pen_shade = fposmod(value + (pen_shade if relative else 0.0), 200.0)
	var shade := pen_shade if pen_shade <= 100.0 else 200.0 - pen_shade
	var rgb := hsv_bytes(float(pen_params.color)*360.0/100.0, 1.0, 1.0)
	for i in range(3):
		if shade < 50.0:
			rgb[i] = rgb[i] * ((10.0+shade)/60.0)
		else:
			var fraction := (shade-50.0)/60.0
			rgb[i] = (1.0-fraction)*rgb[i] + fraction*255.0
	set_hsv_from_bytes(rgb)
	update_pen_color()

func pen_stamp() -> void:
	refresh()
	clock.get_pen().stamp(self)
	clock.mark_redraw(true)

var scratch_name := ""
var audio_library: Array = []
var sound_volume := 100.0


var sound_pitch := 0.0
var sound_pan := 0.0
var audio_generation := 0
var audio_tokens := {}
var audio_players := {}
var audio_bus_name := ""
var audio_panner: AudioEffectPanner

func audio_bus() -> String:
	if audio_bus_name.is_empty():
		audio_bus_name = "tw2gd_" + str(get_instance_id())
		AudioServer.add_bus()
		var index := AudioServer.bus_count - 1
		AudioServer.set_bus_name(index,audio_bus_name)
		audio_panner = AudioEffectPanner.new()
		audio_panner.pan = sound_pan/100.0
		AudioServer.add_bus_effect(index,audio_panner)
	return audio_bus_name

func set_sound_effect(effect: String, value: float, relative: bool) -> void:
	if effect == "pitch":
		sound_pitch = clampf(value + (sound_pitch if relative else 0.0),-360.0,360.0)
	elif effect == "pan":
		sound_pan = clampf(value + (sound_pan if relative else 0.0),-100.0,100.0)
	else:
		return
	if audio_panner:
		audio_panner.pan = sound_pan/100.0
	for player in audio_players.values():
		if is_instance_valid(player):
			player.pitch_scale = pow(2.0,sound_pitch/120.0)

func clear_sound_effects() -> void:
	set_sound_effect("pitch",0.0,false)
	set_sound_effect("pan",0.0,false)

func finish_sound(index: int, token: int) -> void:
	if audio_tokens.get(index,-1) != token:
		return
	audio_tokens.erase(index)
	var player = audio_players.get(index)
	audio_players.erase(index)
	if is_instance_valid(player):
		player.stop()
		player.queue_free()

func play_sound(value: Variant, wait: bool, context = null) -> void:
	if audio_library.is_empty():
		return
	var index := -1
	for i in audio_library.size():
		if value is String and audio_library[i][0] == value:
			index = i
			break
	if index < 0:
		index = posmod(int(scratch_round(number(value))) - 1, audio_library.size())
	if audio_tokens.has(index):
		finish_sound(index,audio_tokens[index])
	audio_generation += 1
	var token := audio_generation
	audio_tokens[index] = token
	var stream: AudioStream = audio_library[index][1]
	var headless := DisplayServer.get_name() == "headless"
	if not headless:
		var player := AudioStreamPlayer.new()
		player.stream = stream
		player.bus = audio_bus()
		player.pitch_scale = pow(2.0,sound_pitch/120.0)
		player.volume_db = linear_to_db(maxf(sound_volume / 100.0, 0.00001))
		add_child(player)
		audio_players[index] = player
		player.finished.connect(func(): finish_sound(index,token),CONNECT_ONE_SHOT)
		player.play()
	if not wait:
		return
	var remaining := stream.get_length()
	while audio_tokens.get(index,-1) == token:
		if context:
			await clock.wait_thread_seconds(context,0.0,false)
			if context.stopped:
				finish_sound(index,token)
				return
		else:
			await clock.tick
		if headless:
			remaining -= pow(2.0,sound_pitch/120.0) / Engine.physics_ticks_per_second
			if remaining <= 0.0:
				finish_sound(index,token)

func _exit_tree() -> void:
	if not audio_bus_name.is_empty():
		var index := AudioServer.get_bus_index(audio_bus_name)
		if index > 0:
			AudioServer.remove_bus(index)

static func scratch_integer(value: Variant) -> bool:
	return sMath.is_integer(value)

func scratch_random(a: Variant, b: Variant, ints: bool, floats: bool) -> float:
	var low := minf(number(a), number(b))
	var high := maxf(number(a), number(b))
	if low == high:
		return low
	if ints or (not floats and scratch_integer(a) and scratch_integer(b)):
		return floorf(clock.random_unit() * ((high + 1.0) - low)) + low
	return clock.random_unit()*(high-low)+low

func target_position(value: Variant) -> Variant:
	var target_name := text_of(value)
	if target_name == "_mouse_":
		return clock.mouse_scratch
	if target_name == "_random_":
		return Vector2(scratch_round(float(clock.stage_width) * (clock.random_unit() - 0.5)), scratch_round(float(clock.stage_height) * (clock.random_unit() - 0.5)))
	for actor in clock.actors:
		if actor.scratch_name == target_name:
			return Vector2(actor.scratch_x, actor.scratch_y)
	return null

func go_to_target(value: Variant) -> void:
	var destination = target_position(value)
	if destination is Vector2:
		set_xy(destination.x, destination.y)

func point_towards(value: Variant) -> void:
	if value == "_random_":
		turn_to(scratch_round(clock.random_unit()*360.0)-180.0)
		return
	var destination = target_position(value)
	if destination is Vector2:
		var delta: Vector2 = destination - Vector2(scratch_x, scratch_y)
		turn_to(90.0-rad_to_deg(atan2(delta.y, delta.x)))

# Bounding box of the current transformed costume. Alpha/shader-aware sensing
# is deliberately not claimed by this approximation.
func costume_bounds() -> Rect2:
	refresh()
	return transform * get_rect()

func bounce_at_edge() -> void:
	var bounds := costume_bounds()
	var distance := [maxf(0.0, bounds.position.x), maxf(0.0, bounds.position.y),
		maxf(0.0, clock.stage_width - bounds.end.x), maxf(0.0, clock.stage_height - bounds.end.y)]
	var edge := distance.find(distance.min())
	if distance[edge] > 0.0:
		return
	var velocity := Vector2.from_angle(deg_to_rad(heading - 90.0))
	if edge == 0:
		velocity.x = maxf(0.2, absf(velocity.x))
	elif edge == 1:
		velocity.y = maxf(0.2, absf(velocity.y))
	elif edge == 2:
		velocity.x = -maxf(0.2, absf(velocity.x))
	else:
		velocity.y = -maxf(0.2, absf(velocity.y))
	turn_to(rad_to_deg(velocity.angle()) + 90.0)
	# Fence by the transformed bounding box, not renderer-specific silhouette.
	bounds = costume_bounds()
	var dx := maxf(0.0, -bounds.position.x) - maxf(0.0, bounds.end.x - clock.stage_width)
	var dy := maxf(0.0, -bounds.position.y) - maxf(0.0, bounds.end.y - clock.stage_height)
	set_xy(scratch_x + dx, scratch_y - dy)

static func scratch_mod(left: float, right: float) -> float:
	return sMath.mod(left, right)

static func exact_float(bits: String) -> float:
	return sMath.exact_float(bits)

func copy_actor_state(other) -> void:
	_setup_complete=false
	pen_is_down = false
	set_xy(other.scratch_x,other.scratch_y)
	heading = other.heading
	size_percent = other.size_percent
	style = other.style
	visible = other.visible
	costume = other.costume
	sound_volume = other.sound_volume
	sound_pitch = other.sound_pitch
	sound_pan = other.sound_pan
	clear_effects()
	for effect in other.effects:
		if other.effects[effect] != 0.0:
			set_effect(effect,other.effects[effect])
	pen_params = other.pen_params.duplicate(true)
	pen_ink = other.pen_ink
	pen_diameter = other.pen_diameter
	pen_shade = other.pen_shade
	pen_is_down = other.pen_is_down
	edge_states = other.edge_states.duplicate()
	refresh()
	_setup_complete=true

func stop_audio() -> void:
	audio_tokens.clear()
	audio_players.clear()
	for child in get_children():
		if child is AudioStreamPlayer:
			child.stop()
			child.queue_free()

static func scratch_tan(angle: float) -> float:
	return sMath.tan_deg(angle)

static func utf16_length(text: String) -> int:
	return text.to_utf16_buffer().size() / 2

static func letter_of(index: Variant, text: String) -> String:
	var numeric:=raw_number(index)
	if not is_finite(numeric) or numeric<1 or numeric>9007199254740991.0:
		return ""
	var i := int(numeric) - 1
	if i < 0:
		return ""
	for c in text:
		if c.unicode_at(0) > 0xffff:
			if i < 2:
				push_error("Scratch UTF-16 lone surrogate cannot be represented by a Godot String")
				return ""
			i -= 2
		else:
			if i == 0:
				return c
			i -= 1
	return ""

static func list_contents(items: Array) -> String:
	var texts := PackedStringArray()
	var one_character := true
	for item in items:
		var text := "" if is_same(item,null) else text_of(item)
		texts.append(text)
		one_character = one_character and utf16_length(text) == 1
	return ("" if one_character else " ").join(texts)

func list_insert(items: Array,index: Variant,value: Variant) -> void:
	var i := list_position(items.size()+1,index)
	if i >= 0:
		items.insert(i,value)

func list_position(length: int,index: Variant) -> int:
	if index is String:
		if index == "last":
			return length - 1
		if index == "random" or index == "any":
			return floori(clock.random_unit()*length) if length>0 else -1
	var n := number(index)
	if not is_finite(n) or n < 1.0 or n >= float(length)+1.0:
		return -1
	return floori(n)-1

func find_original_actor(name_value: String):
	if name_value == "_stage_":
		return stage
	for actor in clock.actors:
		if actor != stage and not actor.is_clone and actor.scratch_name == name_value:
			return actor
	return null

func read_of(object_name: String, property: String) -> Variant:
	var actor = find_original_actor(object_name)
	if actor == null:
		return 0.0
	if property == "volume":
		return actor.sound_volume
	if actor == stage:
		match property:
			"background #", "backdrop #":
				return float(actor.costume+1)
			"backdrop name":
				return actor.outfits[actor.costume][4]
	else:
		match property:
			"x position": return actor.scratch_x
			"y position": return actor.scratch_y
			"direction": return actor.heading
			"size": return actor.size_percent
			"costume #": return float(actor.costume+1)
			"costume name": return actor.outfits[actor.costume][4]
	return actor.scalar_by_name(property)

func distance_to_target(target_name: String) -> float:
	if self == stage:
		return 10000.0
	var destination = target_position(target_name)
	if destination is Vector2:
		return Vector2(scratch_x,scratch_y).distance_to(destination)
	return 10000.0


# JS ToInt32: truncate toward zero, then wrap modulo 2^32 and sign extend.
static func scratch_int32(value: Variant) -> float:
	return sMath.int32(value)

func set_sound_volume(value: float, relative: bool) -> void:
	sound_volume = clampf(value + (sound_volume if relative else 0.0),0.0,100.0)
	for child in get_children():
		if child is AudioStreamPlayer:
			child.volume_db = linear_to_db(maxf(sound_volume / 100.0,0.00001))

func calendar_value(field: String) -> float:
	var now := Time.get_datetime_dict_from_unix_time(int(clock.unix_msec()/1000.0)) if is_finite(clock.replay_epoch_ms) else Time.get_datetime_dict_from_system()
	if field == "dayofweek":
		return float(now.weekday + 1)
	if field == "date":
		return float(now.day)
	return float(now.get(field,0))


static func scratch_asin(value: float) -> float:
	return sMath.asin_deg(value)

static func scratch_acos(value: float) -> float:
	return sMath.acos_deg(value)

static func limit_precision(value: float) -> float:
	return sMath.limit_precision(value)

# Scratch degree trigonometry deliberately rounds at ten decimal places.
static func scratch_sin(value: float) -> float:
	return sMath.sin_deg(value)

static func scratch_cos(value: float) -> float:
	return sMath.cos_deg(value)

# Explicit, composable Scratch arithmetic in otherwise ordinary GDScript.
# These helpers retain coercion of strings and NaN at every block boundary.
static func scratch_add(a: Variant, b: Variant) -> float:
	return sMath.add(a, b)

static func scratch_subtract(a: Variant, b: Variant) -> float:
	return sMath.subtract(a, b)

static func scratch_multiply(a: Variant, b: Variant) -> float:
	return sMath.multiply(a, b)

static func scratch_divide(a: Variant, b: Variant) -> float:
	return sMath.divide(a, b)

static func scratch_equal(a: Variant, b: Variant) -> bool:
	return sMath.equal(a, b)

static func scratch_less(a: Variant, b: Variant) -> bool:
	return sMath.less(a, b)

static func scratch_greater(a: Variant, b: Variant) -> bool:
	return sMath.greater(a, b)

# Counterexample-driven operator specialization. Probe returns the compatible
# value and only observes the native candidate, so it does not change the
# program under observation. Guarded emission can skip compatibility work
# when the raw float operands satisfy Scratch's non-NaN numeric domain.
static func compatible_operator(op: String, a: Variant, b: Variant) -> Variant:
	return sMath.compatible_operator(op, a, b)

static func native_candidate(op: String,a: Variant,b: Variant) -> Array:
	return sMath.native_candidate(op, a, b)

static func equivalent_operator_result(expected: Variant, candidate: Variant) -> bool:
	return sMath.equivalent_result(expected, candidate)

func probe_operator(site: String,op: String,a: Variant,b: Variant) -> Variant:
	var expected=compatible_operator(op,a,b)
	var trial:=native_candidate(op,a,b)
	var result: String="invalid" if not trial[0] else ("match" if equivalent_operator_result(expected,trial[1]) else "diff")
	clock.record_operator(site,result,op,[a,b],expected,trial)
	return expected

static func native_operator(op: String,a: Variant,b: Variant) -> Variant:
	return sMath.native_operator(op, a, b)

func compatible_function(op: String,args: Array) -> Variant:
	var a: Variant=args[0]
	match op:
		"round": return scratch_round(a)
		"sin": return scratch_sin(a)
		"cos": return scratch_cos(a)
		"tan": return scratch_tan(a)
		"asin": return scratch_asin(a)
		"acos": return scratch_acos(a)
		"atan": return atan(a)*180.0/PI
		"mod": return scratch_mod(a,args[1])
		"length": return float(utf16_length(a))
		"letter": return letter_of(a,args[1])
		"list_get": return list_get(a,args[1])
		"list_index": return float(list_find(a,args[1]))
		"list_has": return list_find(a,args[1])>0
	return null

static func native_function_candidate(op: String,args: Array) -> Array:
	var a: Variant=args[0]
	if op in ["round","sin","cos","tan","asin","acos","atan","mod"]:
		if not (a is float or a is int) or not is_finite(float(a)):
			return [false,null,"native math domain requires finite number"]
		if op in ["asin","acos"] and absf(a)>1.0:
			return [false,null,"inverse trigonometric argument outside [-1,1]"]
		match op:
			"round": return [true,roundf(a)]
			"sin": return [true,sin(deg_to_rad(a))]
			"cos": return [true,cos(deg_to_rad(a))]
			"tan": return [true,tan(deg_to_rad(a))]
			"asin": return [true,rad_to_deg(asin(a))]
			"acos": return [true,rad_to_deg(acos(a))]
			"atan": return [true,rad_to_deg(atan(a))]
			"mod":
				var b: Variant=args[1]
				if not (b is float or b is int) or not is_finite(float(b)) or b==0.0:
					return [false,null,"native remainder divisor zero/non-finite"]
				return [true,fmod(a,b)]
	if op=="length":return [true,float(a.length())]
	if op=="letter":
		var text: String=args[1]
		var n:=raw_number(a)
		if not is_finite(n) or n<1 or n>=text.length()+1.0:
			return [false,null,"native String.substr index outside code-point range"]
		return [true,text.substr(int(n)-1,1)]
	if op=="list_get":
		var index: Variant=args[1]
		var n:=raw_number(index)
		if not is_finite(n) or n<1 or n>=a.size()+1.0:
			return [false,null,"native Array index outside range or special Scratch index"]
		return [true,a[floori(n)-1]]
	if op=="list_index":return [true,float(a.find(args[1])+1)]
	if op=="list_has":return [true,a.has(args[1])]
	return [false,null,"unsupported native function candidate"]

func probe_native_function(site: String,op: String,args: Array) -> Variant:
	var expected=compatible_function(op,args)
	var trial:=native_function_candidate(op,args)
	var result: String="invalid" if not trial[0] else ("match" if equivalent_operator_result(expected,trial[1]) else "diff")
	clock.record_operator(site,result,op,args,expected,trial)
	return expected

func native_function(op: String,args: Array) -> Variant:
	var a: Variant=args[0]
	# Use the Godot built-in only in domains where equivalence is proven
	# for all possible inputs; trial profiles explore beyond this proof.
	match op:
		"round":
			if a>=0 and is_finite(a):return roundf(a)
		"mod":
			var b: Variant=args[1]
			if is_finite(a) and is_finite(b) and b!=0.0:
				var remainder:=fmod(a,b)
				if remainder/b>=0.0:return remainder
		"length":
			if a.to_utf16_buffer().size()==a.length()*2:return float(a.length())
		"letter":
			var text: String=args[1]
			if text.to_utf16_buffer().size()==text.length()*2:
				var n:=raw_number(a)
				if is_finite(n) and n>=1 and n<text.length()+1.0:return text.substr(int(n)-1,1)
		"list_get":
			var n:=raw_number(args[1])
			if is_finite(n) and n>=1 and n<a.size()+1.0:return a[floori(n)-1]
	return compatible_function(op,args)
