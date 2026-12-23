extends Node

signal tick
var frame := 0
var actors: Array = []
var pen

func _ready() -> void:
	actors = get_children()
	for actor in actors:
		actor.initialize()
	for actor in actors:
		actor.green_flag()
	_observe()

func _physics_process(_delta: float) -> void:
	frame += 1
	tick.emit()
	_observe()

func _observe() -> void:
	for actor in actors:
		actor.refresh()
	if "--trace" in OS.get_cmdline_user_args():
		var states := []
		for actor in actors:
			states.append(actor.snapshot())
		print("TW2GD ", JSON.stringify([frame, states], "", true, true))

	if "--trace-behavior" in OS.get_cmdline_user_args():
		var behavior := []
		for actor in actors:
			behavior.append({"name":actor.scratch_name, "state":actor.snapshot(),
				"direction":actor.heading, "size":actor.size_percent, "visible":actor.visible,
				"costume":actor.costume, "effects":actor.effects})
		print("TW2GD_BEHAVIOR ", JSON.stringify([frame, behavior], "", true, true))

	if "--trace-visual" in OS.get_cmdline_user_args():
		var visual := []
		for actor in actors:
			visual.append([actor.effects, actor.pen_is_down, actor.pen_diameter])
		print("TW2GD_VIS ", JSON.stringify([frame, visual, (pen.trace_events if pen else [])], "", true, true))
		if pen:
			pen.trace_events.clear()

func mark_redraw(_force := false) -> void:
	pass

func get_pen():
	if not pen:
		pen = preload("res://pen_canvas.gd").new()
		add_child(pen)
	return pen

func move_layer(actor, front: bool) -> void:
	if actor == actors[0]:
		return
	var sprites := actors.slice(1)
	sprites.sort_custom(func(a,b): return a.z_index < b.z_index)
	sprites.erase(actor)
	if front:
		sprites.push_back(actor)
	else:
		sprites.push_front(actor)
	for i in sprites.size():
		sprites[i].z_index = i

func trigger_key(key: String) -> void:
	for actor in actors:
		actor.key_hat(key)

func wait_seconds(seconds: float) -> void:
	var until := frame + maxi(1, ceili(seconds * Engine.physics_ticks_per_second))
	while frame < until:
		await tick

var keys_down := {}
var timer_start := 0
var loudness := -1.0

func _input(event: InputEvent) -> void:
	if event is InputEventKey:
		if event.pressed:
			keys_down[event.keycode] = true
		else:
			keys_down.erase(event.keycode)

	if event is InputEventKey and event.pressed:
		var keys := {KEY_UP: "up arrow", KEY_DOWN: "down arrow", KEY_LEFT: "left arrow",
			KEY_RIGHT: "right arrow", KEY_SPACE: "space", KEY_ENTER: "enter"}
		trigger_key(keys.get(event.keycode, OS.get_keycode_string(event.keycode).to_lower()))
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		var clicked = null
		for actor in actors.slice(1):
			if actor.visible and actor.get_rect().has_point(actor.to_local(event.position)):
				if clicked == null or actor.z_index >= clicked.z_index:
					clicked = actor
		if clicked:
			clicked.click_hat()
		else:
			actors[0].click_hat()

func move_layers(actor, count: float) -> void:
	if actor == actors[0]:
		return
	var sprites := actors.slice(1)
	sprites.sort_custom(func(a,b): return a.z_index < b.z_index)
	var previous := sprites.find(actor)
	sprites.erase(actor)
	sprites.insert(clampi(previous+int(count),0,sprites.size()),actor)
	for i in sprites.size():
		sprites[i].z_index = i
