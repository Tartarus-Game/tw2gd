extends Node2D
# Only the pending frame's commands are retained. The viewport is the persistent
# 480x360 paint surface; completed batches are freed after rendering.

class StrokeBatch extends Node2D:
	var strokes: Array = []
	func _draw() -> void:
		for stroke in strokes:
			var start: Vector2 = stroke[0]
			var finish: Vector2 = stroke[1]
			var radius: float = stroke[2] * 0.5
			var ink: Color = stroke[3]
			if start.is_equal_approx(finish):
				draw_circle(start, radius, ink, true, -1.0, true)
				continue
			# One capsule polygon, so translucent caps don't double-blend.
			var angle := (finish - start).angle()
			var polygon := PackedVector2Array()
			for i in range(13):
				polygon.append(finish + Vector2.from_angle(angle - PI/2.0 + PI*i/12.0) * radius)
			for i in range(13):
				polygon.append(start + Vector2.from_angle(angle + PI/2.0 + PI*i/12.0) * radius)
			draw_colored_polygon(polygon, ink)

var surface: SubViewport
var pending: Array = []
var clear_pending := true
var in_flight := false
var trace_enabled := false
var trace_events: Array = []
var headless := false

func _ready() -> void:
	headless = DisplayServer.get_name() == "headless"
	trace_enabled = "--trace-visual" in OS.get_cmdline_user_args()
	z_index = -1
	if headless:
		return
	surface = SubViewport.new()
	surface.size = Vector2i(480, 360)
	surface.transparent_bg = true
	surface.render_target_update_mode = SubViewport.UPDATE_DISABLED
	surface.render_target_clear_mode = SubViewport.CLEAR_MODE_ONCE
	add_child(surface)
	var display := Sprite2D.new()
	display.centered = false
	display.texture = surface.get_texture()
	var alpha_shader := Shader.new()
	alpha_shader.code = "shader_type canvas_item; render_mode unshaded, blend_premul_alpha;"
	var blend := ShaderMaterial.new()
	blend.shader = alpha_shader
	display.material = blend
	add_child(display)
	RenderingServer.frame_post_draw.connect(_complete_batch)

func clear_ink() -> void:
	for command in pending:
		if command is Sprite2D:
			command.free()
	pending.clear()
	clear_pending = true
	if trace_enabled:
		trace_events.append(["clear"])

func stroke(start: Vector2, finish: Vector2, diameter: float, ink: Color) -> void:
	if trace_enabled:
		trace_events.append(["stroke", start.x, -start.y, finish.x, -finish.y, diameter, ink.r, ink.g, ink.b, ink.a])
	if not headless:
		pending.append([start + Vector2(240,180), finish + Vector2(240,180), diameter, ink])

func stamp(actor: Sprite2D) -> void:
	if not actor.texture:
		return
	if trace_enabled:
		trace_events.append(["stamp", actor.name, actor.position.x, actor.position.y])
	if not headless:
		# Freeze the costume, transform and material at invocation time.
		var frozen := Sprite2D.new()
		frozen.texture = actor.texture
		frozen.transform = actor.transform
		frozen.offset = actor.offset
		frozen.centered = actor.centered
		frozen.flip_h = actor.flip_h
		frozen.flip_v = actor.flip_v
		frozen.texture_filter = actor.texture_filter
		if actor.material:
			frozen.material = actor.material.duplicate()
		pending.append(frozen)

func _process(_delta: float) -> void:
	if headless or in_flight or (pending.is_empty() and not clear_pending):
		return
	surface.render_target_clear_mode = SubViewport.CLEAR_MODE_ONCE if clear_pending else SubViewport.CLEAR_MODE_NEVER
	clear_pending = false
	var batch: StrokeBatch = null
	for command in pending:
		if command is Sprite2D:
			surface.add_child(command)
			batch = null
		else:
			if not batch:
				batch = StrokeBatch.new()
				surface.add_child(batch)
			batch.strokes.append(command)
	pending.clear()
	in_flight = true
	surface.render_target_update_mode = SubViewport.UPDATE_ONCE

func _complete_batch() -> void:
	if not in_flight:
		return
	for child in surface.get_children():
		surface.remove_child(child)
		child.queue_free()
	in_flight = false

func _exit_tree() -> void:
	for command in pending:
		if command is Sprite2D:
			command.free()
