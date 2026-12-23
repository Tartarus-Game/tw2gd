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
var has_ink := false
var cpu_enabled := false
var cpu_ink: Image
const CPU_TILE := 32
var cpu_pending: Dictionary = {}
var stage_width := 480
var stage_height := 360
class StampSnapshot extends RefCounted:
	var texture: Texture2D
	var effects: Dictionary
	var outfits: Array
	var costume: int
	var size_percent: float
	var heading: float
	var style: String
	var scratch_x: float
	var scratch_y: float
	var outfit_is_svg: bool
	var collision_matrix_cache: PackedFloat32Array
	var collision_inverse_cache: PackedFloat32Array
	var collision_images: Dictionary
	var clock
	func freeze(actor) -> void:
		clock=actor.clock
		texture=actor.texture
		effects=actor.effects.duplicate()
		outfits=actor.outfits
		costume=actor.costume
		size_percent=actor.size_percent
		heading=actor.heading
		style=actor.style
		scratch_x=actor.scratch_x
		scratch_y=actor.scratch_y
		outfit_is_svg=actor.outfit_is_svg
		collision_matrix_cache=actor.collision_matrix_cache
		collision_inverse_cache=actor.collision_inverse_cache
		collision_images=actor.collision_images
	func collision_image() -> Image:
		var key:=texture.get_instance_id()
		if not collision_images.has(key): collision_images[key]=texture.get_image()
		return collision_images[key]
const Collision=preload("res://collision.gd")

func _ready() -> void:
	stage_width=get_parent().stage_width
	stage_height=get_parent().stage_height
	headless = DisplayServer.get_name() == "headless"
	if cpu_enabled:
		cpu_ink=Image.create_empty(stage_width,stage_height,false,Image.FORMAT_RGBA8)
		cpu_ink.fill(Color(0,0,0,0))
	trace_enabled = "--trace-visual" in OS.get_cmdline_user_args()
	z_index = -1
	if headless:
		return
	surface = SubViewport.new()
	surface.size = Vector2i(stage_width,stage_height)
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
	has_ink = false
	if cpu_ink: cpu_ink.fill(Color(0,0,0,0))
	cpu_pending.clear()
	for command in pending:
		if command is Sprite2D:
			command.free()
	pending.clear()
	clear_pending = true
	if trace_enabled:
		trace_events.append(["clear"])

func stroke(start: Vector2, finish: Vector2, diameter: float, ink: Color) -> void:
	has_ink = true
	if cpu_ink:
		var offset:=0.5 if diameter==1.0 or diameter==3.0 else 0.0
		var origin:=Vector2(stage_width/2.0+offset,stage_height/2.0-offset)
		var radius:=Vector2.ONE*(diameter*0.5+0.5)
		var low:=(start.min(finish)+origin-radius).floor()
		var high:=(start.max(finish)+origin+radius).ceil()
		queue_cpu([start,finish,diameter,ink],Rect2(low,high-low+Vector2.ONE))
	if trace_enabled:
		trace_events.append(["stroke", start.x, -start.y, finish.x, -finish.y, diameter, ink.r, ink.g, ink.b, ink.a])
	if not headless:
		pending.append([start + Vector2(stage_width/2.0,stage_height/2.0), finish + Vector2(stage_width/2.0,stage_height/2.0), diameter, ink])

func stamp(actor: Sprite2D) -> void:
	if not actor.texture:
		return
	has_ink = true
	if cpu_ink:
		Collision.prepare_actor(actor)
		var snapshot:=StampSnapshot.new()
		snapshot.freeze(actor)
		queue_cpu(snapshot,Collision.query_bounds(snapshot).grow_individual(0,0,1,1))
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

# Maintain a CPU premultiplied silhouette only for programs that perform
# color sensing. This avoids GPU readbacks in script evaluation.
func cpu_blend(x: int,y: int,src: Vector4i) -> void:
	if src.w<=0:
		return
	var dest:=cpu_ink.get_pixel(x,y)
	var left:=1-src.w/255.0
	cpu_ink.set_pixel(x,y,Color8(Collision.byte(src.x+dest.r8*left),Collision.byte(src.y+dest.g8*left),Collision.byte(src.z+dest.b8*left),Collision.byte(src.w+dest.a8*left)))

func queue_cpu(command: Variant, area: Rect2) -> void:
	var clipped:=area.intersection(Rect2(Vector2.ZERO,Vector2(stage_width,stage_height)))
	if not clipped.has_area(): return
	for ty in range(floori(clipped.position.y/CPU_TILE),ceili(clipped.end.y/CPU_TILE)):
		for tx in range(floori(clipped.position.x/CPU_TILE),ceili(clipped.end.x/CPU_TILE)):
			var key:=Vector2i(tx,ty)
			if not cpu_pending.has(key): cpu_pending[key]=[]
			cpu_pending[key].append(command)

# The pinned software WebGL reference rasterizer places the line quad on a
# 1/16-pixel subpixel grid. For an axis-aligned quad, interpolate the
# shader's original longitudinal/perpendicular coordinates over those
# snapped bounds. This keeps the antialiasing geometry rather than
# changing the color comparison tolerance.
static func raster_edge(value: float) -> float:
	return roundf(value * 16.0) / 16.0

func cpu_stroke(start: Vector2, finish: Vector2, diameter: float, ink: Color, tile: Rect2i) -> void:
	var offset:=0.5 if diameter==1.0 or diameter==3.0 else 0.0
	var a:=start+Vector2(stage_width/2.0+offset,stage_height/2.0-offset)
	var b:=finish+Vector2(stage_width/2.0+offset,stage_height/2.0-offset)
	var radius:=diameter*0.5+0.5
	var delta:=b-a
	var squared:=delta.length_squared()
	var length:=sqrt(squared)
	var horizontal:=a.y==b.y and a.x!=b.x
	var vertical:=a.x==b.x and a.y!=b.y
	var pixel_centered:=a.x-0.5==roundf(a.x-0.5) and a.y-0.5==roundf(a.y-0.5) and b.x-0.5==roundf(b.x-0.5) and b.y-0.5==roundf(b.y-0.5)
	var expanded:=diameter*0.5+sqrt(2.0)
	var along0:=0.0
	var along1:=0.0
	var across0:=0.0
	var across1:=0.0
	if horizontal or vertical:
		var a_long:=a.x if horizontal else a.y
		var b_long:=b.x if horizontal else b.y
		var cross:=a.y if horizontal else a.x
		along0=raster_edge(minf(a_long,b_long)-expanded)
		along1=raster_edge(maxf(a_long,b_long)+expanded)
		across0=raster_edge(cross-expanded)
		across1=raster_edge(cross+expanded)
	var low:=Vector2(minf(a.x,b.x),minf(a.y,b.y))-Vector2.ONE*radius
	var high:=Vector2(maxf(a.x,b.x),maxf(a.y,b.y))+Vector2.ONE*radius
	for y in range(maxi(tile.position.y,floori(low.y)),mini(tile.end.y,ceili(high.y)+1)):
		for x in range(maxi(tile.position.x,floori(low.x)),mini(tile.end.x,ceili(high.x)+1)):
			var point:=Vector2(x+0.5,y+0.5)
			var distance: float
			if horizontal or vertical:
				var long_pos:=point.x if horizontal else point.y
				var cross_pos:=point.y if horizontal else point.x
				var u:=(long_pos-along0)/(along1-along0)*(length+2.0*expanded)-expanded
				var v:=(cross_pos-across0)/(across1-across0)*2.0*expanded-expanded
				distance=Vector2(u-clampf(u,0.0,length),v).length()
			else:
				var closest:=a+delta*clampf((point-a).dot(delta)/squared,0,1) if squared>0 else a
				distance=point.distance_to(closest)
			var alpha:=clampf(radius-distance,0,1)*ink.a
			# Exact half-alpha on a pixel-centered one-pixel line is sensitive
			# to the reference SwiftShader triangle interpolation. The
			# observed forward axis-aligned strip preserves the tie on its
			# first triangle, and under-rounds it on the other. Reverse
			# horizontal and reverse vertical strips have different
			# interpolation orientation. Keep this as a software-renderer
			# compatibility rule, not a relaxed color threshold.
			if diameter==1.0 and alpha>0 and alpha<1:
				var preserve_tie:=false
				if pixel_centered and distance<0.00001:
					if horizontal and delta.x>0:
						preserve_tie=point.x<(a.x+b.x)*0.5
					elif vertical:
						preserve_tie=delta.y>0 or point.y<(a.y+b.y)*0.5
				if not preserve_tie:
					alpha=maxf(0,alpha-0.0000001)
			cpu_blend(x,y,Vector4i(Collision.byte(ink.r*alpha*255),Collision.byte(ink.g*alpha*255),Collision.byte(ink.b*alpha*255),Collision.byte(alpha*255)))

func cpu_stamp(actor, tile: Rect2i) -> void:
	var area:=Collision.query_bounds(actor)
	for y in range(maxi(tile.position.y,int(area.position.y)),mini(tile.end.y,int(area.end.y)+1)):
		for x in range(maxi(tile.position.x,int(area.position.x)),mini(tile.end.x,int(area.end.x)+1)):
			cpu_blend(x,y,Collision.sample(actor,Vector2(x+0.5,y+0.5)))

func flush_cpu_tile(key: Vector2i) -> void:
	if not cpu_pending.has(key): return
	var tile:=Rect2i(key*CPU_TILE,Vector2i(CPU_TILE,CPU_TILE)).intersection(Rect2i(0,0,stage_width,stage_height))
	for command in cpu_pending[key]:
		if command is Array:
			cpu_stroke(command[0],command[1],command[2],command[3],tile)
		else:
			cpu_stamp(command,tile)
	cpu_pending.erase(key)

func cpu_sample(point: Vector2) -> Vector4i:
	# Rendering is lazy, but a color query observes every preceding Pen
	# operation (including the frozen costumes/coordinates of stamps).
	if not cpu_ink or point.x<0 or point.x>stage_width or point.y<0 or point.y>stage_height:
		return Vector4i.ZERO
	var pixel:=Vector2i(clampi(floori(point.x*(stage_width-1)/float(stage_width)),0,stage_width-1),clampi(floori(point.y*(stage_height-1)/float(stage_height)),0,stage_height-1))
	flush_cpu_tile(Vector2i(floori(pixel.x/float(CPU_TILE)),floori(pixel.y/float(CPU_TILE))))
	var c:=cpu_ink.get_pixelv(pixel)
	return Vector4i(c.r8,c.g8,c.b8,c.a8)
