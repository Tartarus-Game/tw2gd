extends Node

signal tick
var frame := 0
var counter := 0
var answer := ""
var actors: Array = []
var pen

func _ready() -> void:
	actors = get_children()
	for actor in actors:
		actor.initialize()
	initialize_monitors()
	for actor in actors:
		actor.green_flag()
	_observe()

func _physics_process(_delta: float) -> void:
	frame += 1
	tick.emit()
	_observe()

func _observe() -> void:
	refresh_monitors()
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


const MONITOR_DEFS := "[]"
var monitors := {}
var monitor_overlay: CanvasLayer

func initialize_monitors() -> void:
	monitor_overlay = CanvasLayer.new()
	monitor_overlay.layer = 10
	add_child(monitor_overlay)
	var definitions = JSON.parse_string(MONITOR_DEFS)
	if not definitions is Array:
		return
	for definition in definitions:
		if definition.opcode in ["data_variable", "data_listcontents"]:
			ensure_monitor(definition.id, definition)
			set_monitor_visibility(definition.id, definition.get("visible",false))

func ensure_monitor(id: String, definition := {}) -> void:
	if monitors.has(id):
		return
	for actor in actors:
		if actor.is_clone or is_same(actor.monitor_value(id), null):
			continue
		var panel := PanelContainer.new()
		panel.position = Vector2(definition.get("x",5), definition.get("y",5+monitors.size()*28))
		panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var label := Label.new()
		label.mouse_filter = Control.MOUSE_FILTER_IGNORE
		panel.add_child(label)
		monitor_overlay.add_child(panel)
		panel.hide()
		monitors[id] = {"actor":actor,"panel":panel,"label":label,"shown":false,"value":null}
		return

func set_monitor_visibility(id: String, shown: bool) -> void:
	ensure_monitor(id)
	if monitors.has(id):
		monitors[id].shown = shown
		monitors[id].panel.visible = shown

func refresh_monitors() -> void:
	for id in monitors:
		var m = monitors[id]
		if not m.shown:
			continue
		var val = m.actor.monitor_value(id)
		if typeof(val) == typeof(m.value) and val == m.value:
			continue
		m.value = val.duplicate(true) if val is Array else val
		if DisplayServer.get_name() != "headless":
			var caption: String = m.actor.monitor_name(id)
			if m.actor != actors[0]:
				caption = m.actor.scratch_name + ": " + caption
			if val is Array:
				var rows := PackedStringArray()
				for index in val.size():
					rows.append(str(index + 1) + "  " + m.actor.text_of(val[index]))
				m.label.text = caption + "\n" + "\n".join(rows)
			else:
				m.label.text = caption + "  " + m.actor.text_of(val)
	if "--trace-monitors" in OS.get_cmdline_user_args():
		var state := {}
		for id in monitors:
			state[id] = [monitors[id].shown, monitors[id].actor.monitor_value(id)]
		print("TW2GD_MONITORS ",JSON.stringify([frame,state]))

func stop_all_audio() -> void:
	for actor in actors:
		actor.stop_audio()
