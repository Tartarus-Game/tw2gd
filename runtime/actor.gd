extends Sprite2D

var stage
var clock
var scratch_x: float
var scratch_y: float
var heading: float
var size_percent: float
var style: String
var outfits: Array
var costume: int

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

func refresh() -> void:
	position = Vector2(240.0 + scratch_x, 180.0 - scratch_y)
	if has_node("Speech"):
		get_node("Speech").global_position = position + Vector2(15, -40)
	rotation_degrees = heading - 90.0 if style == "all around" else 0.0
	flip_h = style == "left-right" and heading < 0
	if outfits.is_empty():
		return
	var outfit: Array = outfits[costume]
	texture = outfit[0]
	offset = texture.get_size() * 0.5 - Vector2(outfit[1], outfit[2])
	if flip_h:
		offset.x *= -1
	scale = Vector2.ONE * size_percent / (100.0 * outfit[3])

func move_steps(distance: float) -> void:
	var radians := deg_to_rad(90.0 - heading)
	scratch_x += cos(radians) * distance
	scratch_y += sin(radians) * distance

func turn_to(angle: float) -> void:
	heading = fposmod(angle + 180.0, 360.0) - 180.0
	if heading == -180.0:
		heading = 180.0

func switch_costume(value: Variant) -> void:
	if outfits.is_empty():
		return
	if value is String:
		for i in outfits.size():
			if outfits[i][4] == value:
				costume = i
				return
		if value == "next costume" or value == "previous costume":
			costume = posmod(costume + (1 if value == "next costume" else -1), outfits.size())
			return
		if not value.is_valid_float():
			return
	costume = posmod(int(scratch_round(number(value))) - 1, outfits.size())

static func number(value: Variant) -> float:
	if value is String and not value.strip_edges().is_valid_float():
		return 0.0
	var converted := float(value)
	return 0.0 if is_nan(converted) else converted

static func truth(value: Variant) -> bool:
	if value is String:
		return value != "" and value != "0" and value.to_lower() != "false"
	return bool(value)

static func text_of(value: Variant) -> String:
	if value is float and is_finite(value) and absf(value) < 9.0e18 and value == floorf(value):
		return str(int(value))
	return str(value)

static func compare(a: Variant, b: Variant) -> int:
	if (a is String and not a.strip_edges().is_valid_float()) or (b is String and not b.strip_edges().is_valid_float()):
		var x := text_of(a).to_lower()
		var y := text_of(b).to_lower()
		return 0 if x == y else (-1 if x < y else 1)
	var left := number(a)
	var right := number(b)
	return 0 if left == right else (-1 if left < right else 1)

static func scratch_round(value: float) -> float:
	if value >= -0.5 and value < 0.0:
		return -0.0
	var base := floorf(value)
	return base + 1.0 if value - base >= 0.5 else base

static func list_index(items: Array, index: Variant) -> int:
	if index is String and index == "last":
		return items.size() - 1
	var i := floori(number(index)) - 1
	return i if i >= 0 and i < items.size() else -1

static func list_get(items: Array, index: Variant) -> Variant:
	var i := list_index(items, index)
	return items[i] if i >= 0 else ""

static func list_delete(items: Array, index: Variant) -> void:
	if index is String and index == "all":
		items.clear()
		return
	var i := list_index(items, index)
	if i >= 0:
		items.remove_at(i)

static func list_replace(items: Array, index: Variant, value: Variant) -> void:
	var i := list_index(items, index)
	if i >= 0:
		items[i] = value

static func list_find(items: Array, value: Variant) -> int:
	for i in items.size():
		if compare(items[i], value) == 0:
			return i + 1
	return 0

func set_xy(x: float, y: float) -> void:
	scratch_x = x
	scratch_y = y

func key_pressed(key: Variant) -> bool:
	var key_name := text_of(key).to_lower()
	var special := {"up arrow": KEY_UP, "down arrow": KEY_DOWN, "left arrow": KEY_LEFT, "right arrow": KEY_RIGHT, "space": KEY_SPACE, "enter": KEY_ENTER}
	if key_name == "any":
		return not clock.keys_down.is_empty()
	if special.has(key_name):
		return Input.is_key_pressed(special[key_name])
	return key_name.length() == 1 and Input.is_key_pressed(key_name.to_upper().unicode_at(0))

func say_message(message: Variant) -> void:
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
