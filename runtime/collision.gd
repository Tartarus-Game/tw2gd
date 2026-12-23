extends RefCounted
# CPU pixel sensing at the native Scratch stage grid. Do not use Godot physics
# shapes: touching blocks sample costumes, not convex collider geometry.
const STAGE := Rect2(Vector2.ZERO,Vector2(480,360))
const ZERO := Vector4i(0,0,0,0)

static func byte(value: float) -> int:
	var clamped := clampf(value,0,255)
	var base := floori(clamped)
	var rest := clamped-base
	return base+1 if rest>0.5 or (rest==0.5 and base%2==1) else base

static func rgb(value: Variant) -> Vector3i:
	if value is Vector3i:
		return value
	if value is Array and value.size()==3:
		return Vector3i(int(value[0]),int(value[1]),int(value[2]))
	if value is String and value.begins_with("#"):
		var hex: String = value.substr(1)
		if hex.length()==3:
			hex=hex[0]+hex[0]+hex[1]+hex[1]+hex[2]+hex[2]
		if hex.length()!=6 or not hex.is_valid_hex_number(false):
			return Vector3i.ZERO
		var n := hex.hex_to_int()
		return Vector3i((n>>16)&255,(n>>8)&255,n&255)
	var n: float = float(value) if value is int or value is float or value is bool else str(value).to_float()
	if not is_finite(n):
		n=0
	var bits := int(fposmod(floorf(n) if n>=0 else ceilf(n),4294967296.0))
	return Vector3i((bits>>16)&255,(bits>>8)&255,bits&255)

# Match the renderer's Float32 model/inverse matrices and its double
# precision AABB arithmetic *before* integer snapping. Godot Vector2 would
# lose the sub-ULP expansion at cardinal rotations.
static func prepare_actor(actor) -> void:
	actor.refresh()
	actor.collision_matrix_cache=matrix(actor) if actor.texture and actor.size_percent!=0 else PackedFloat32Array()
	actor.collision_inverse_cache=make_inverse(actor.collision_matrix_cache)

static func make_inverse(m: PackedFloat32Array) -> PackedFloat32Array:
	if m.size()!=6: return PackedFloat32Array()
	var det: float=m[0]*m[3]-m[1]*m[2]
	if det==0: return PackedFloat32Array()
	return PackedFloat32Array([m[3]/det,-m[1]/det,-m[2]/det,m[0]/det,(m[2]*m[5]-m[3]*m[4])/det,(m[1]*m[4]-m[0]*m[5])/det])

static func matrix(actor) -> PackedFloat32Array:
	var outfit: Array=actor.outfits[actor.costume]
	var resolution: float=outfit[3]
	var width: float=actor.texture.get_width()/resolution
	var height: float=actor.texture.get_height()/resolution
	var scale_x: float=actor.size_percent
	var scale_y: float=actor.size_percent
	var direction: float=actor.heading if actor.style=="all around" else 90.0
	if actor.style=="left-right" and actor.heading<0:
		scale_x=-scale_x
	var angle: float=(270.0-direction)*PI/180.0
	var trig:=PackedFloat32Array([cos(angle),sin(angle)])
	var adjusted:=PackedFloat32Array([(outfit[1]/resolution-width/2)*scale_x/100.0,-(outfit[2]/resolution-height/2)*scale_y/100.0])
	var scaled:=PackedFloat32Array([width*scale_x/100.0,height*scale_y/100.0])
	return PackedFloat32Array([scaled[0]*trig[0],scaled[0]*trig[1],-scaled[1]*trig[1],scaled[1]*trig[0],trig[0]*adjusted[0]-trig[1]*adjusted[1]+(actor.scratch_x if actor.clock.high_quality else actor.scratch_round(actor.scratch_x)),trig[1]*adjusted[0]+trig[0]*adjusted[1]+(actor.scratch_y if actor.clock.high_quality else actor.scratch_round(actor.scratch_y))])

static func raw_bounds(actor) -> Array:
	if not actor.texture or actor.size_percent==0:
		return [0.0,0.0,0.0,0.0]
	var m: PackedFloat32Array=actor.collision_matrix_cache
	if m.size()!=6: m=matrix(actor)
	var half_x: float=absf(0.5*m[0])+absf(0.5*m[2])
	var half_y: float=absf(0.5*m[1])+absf(0.5*m[3])
	# Keep Scratch coordinates until snapping; adding screen offsets first
	# discards tiny but significant edge errors.
	return [m[4]-half_x,m[5]-half_y,m[4]+half_x,m[5]+half_y]

static func snapped_bounds(actor,clip_stage:=false) -> Rect2:
	var b:=raw_bounds(actor)
	if clip_stage:
		b[0]=clampf(b[0],-actor.clock.stage_width/2.0,actor.clock.stage_width/2.0);b[2]=clampf(b[2],-actor.clock.stage_width/2.0,actor.clock.stage_width/2.0)
		b[1]=clampf(b[1],-actor.clock.stage_height/2.0,actor.clock.stage_height/2.0);b[3]=clampf(b[3],-actor.clock.stage_height/2.0,actor.clock.stage_height/2.0)
	var left:=floori(b[0]);var right:=ceili(b[2])
	var bottom:=floori(b[1]);var top:=ceili(b[3])
	return Rect2(Vector2(actor.clock.stage_width/2.0+left,actor.clock.stage_height/2.0-top),Vector2(right-left,top-bottom))

static func query_bounds(actor) -> Rect2:
	return snapped_bounds(actor,true)

static func inclusive_intersection(a: Rect2,b: Rect2) -> Rect2:
	var start:=Vector2(maxf(a.position.x,b.position.x),maxf(a.position.y,b.position.y))
	var end:=Vector2(minf(a.end.x,b.end.x),minf(a.end.y,b.end.y))
	return Rect2(start,end-start)

static func uv_at(actor, point: Vector2) -> Vector2:
	if not actor.texture or actor.size_percent==0:
		return Vector2(-1000,-1000)
	var inv: PackedFloat32Array=actor.collision_inverse_cache
	if inv.size()!=6:
		inv=make_inverse(matrix(actor))
		if inv.size()!=6:
			return Vector2(-1000,-1000)
	var x: float=point.x-actor.clock.stage_width/2.0
	var y: float=actor.clock.stage_height/2.0-point.y
	var uv:=Vector2(0.5-(x*inv[0]+y*inv[2]+inv[4]),0.5+(x*inv[1]+y*inv[3]+inv[5]))
	if absf(uv.x)<0.000001: uv.x=0
	if absf(uv.y)<0.000001: uv.y=0
	return effect_uv(actor,uv)

static func effect_uv(actor,uv: Vector2) -> Vector2:
	if uv.x>=0 and uv.x<1 and uv.y>=0 and uv.y<1:
		var e: Dictionary=actor.effects
		if e.mosaic!=0.0:
			var tiles:=clampf(floorf((absf(e.mosaic)+10.0)/10.0+0.5),1,512)
			uv=Vector2(fmod(uv.x*tiles,1),fmod(uv.y*tiles,1))
		if e.pixelate!=0.0:
			var skin: Vector2=actor.texture.get_size()/float(actor.outfits[actor.costume][3])
			var grid:=skin/(absf(e.pixelate)/10.0)
			uv=((uv*grid).floor()+Vector2(0.5,0.5))/grid
		if e.whirl!=0.0:
			var offset:=uv-Vector2(0.5,0.5)
			var weight:=maxf(1-2*offset.length(),0)
			uv=offset.rotated(deg_to_rad(e.whirl)*weight*weight)+Vector2(0.5,0.5)
		if e.fisheye!=0.0:
			var v: Vector2=(uv-Vector2(0.5,0.5))*2
			var radius:=v.length()
			if radius>0:
				uv=Vector2(0.5,0.5)+v/radius*pow(minf(radius,1),maxf(0,(e.fisheye+100)/100))*maxf(1,radius)*0.5
	return uv

static func alpha_at(image: Image,x: int,y: int) -> bool:
	return x>=0 and y>=0 and x<image.get_width() and y<image.get_height() and image.get_pixel(x,y).a8>0

static func alpha_touch(actor, point: Vector2) -> bool:
	var image: Image=actor.collision_image()
	if not image or image.is_empty():
		return false
	var uv:=uv_at(actor,point)
	var x:=floori(uv.x*(image.get_width()-1))
	var y:=floori(uv.y*(image.get_height()-1))
	if actor.outfit_is_svg and (not is_equal_approx(actor.size_percent,100.0) or fmod(actor.heading,90.0)!=0 or actor.effects.mosaic!=0 or actor.effects.pixelate!=0 or actor.effects.fisheye!=0 or actor.effects.whirl!=0):
		return alpha_at(image,x,y) or alpha_at(image,x+1,y) or alpha_at(image,x,y+1) or alpha_at(image,x+1,y+1)
	return alpha_at(image,x,y)

static func sample(actor, point: Vector2, ignore_ghost:=false) -> Vector4i:
	var image: Image=actor.collision_image()
	if not image or image.is_empty():
		return ZERO
	var uv:=uv_at(actor,point)
	if uv.x<0 or uv.x>1 or uv.y<0 or uv.y>1:
		return ZERO
	var pixel:=image.get_pixel(clampi(floori(uv.x*(image.get_width()-1)),0,image.get_width()-1),clampi(floori(uv.y*(image.get_height()-1)),0,image.get_height()-1))
	var a:=pixel.a8
	if a==0: return ZERO
	var e: Dictionary=actor.effects
	var r:=byte(pixel.r8*a/255.0)
	var g:=byte(pixel.g8*a/255.0)
	var b:=byte(pixel.b8*a/255.0)
	if e.color!=0 or e.brightness!=0:
		var straight:=Color8(byte(r*255.0/a),byte(g*255.0/a),byte(b*255.0/a))
		if e.color!=0:
			var h:=straight.h
			var s:=straight.s
			var v:=straight.v
			if v<0.055:
				h=0;s=1;v=0.055
			elif s<0.09:
				h=0;s=0.09
			straight=Color.from_hsv(fposmod(h+e.color/200.0,1),s,v)
		var brightness: float=clampf(e.brightness,-100,100)*2.55
		r=byte(byte(straight.r8+brightness)*a/255.0)
		g=byte(byte(straight.g8+brightness)*a/255.0)
		b=byte(byte(straight.b8+brightness)*a/255.0)
	if not ignore_ghost:
		var ghost: float=1-clampf(e.ghost,0,100)/100
		r=byte(r*ghost);g=byte(g*ghost);b=byte(b*ghost);a=byte(a*ghost)
	return Vector4i(r,g,b,a)

static func matches(pixel: Vector4i,target: Vector3i, mask:=false) -> bool:
	if mask:
		return pixel.w>0 and (pixel.x&252)==(target.x&252) and (pixel.y&252)==(target.y&252) and (pixel.z&252)==(target.z&252)
	return (pixel.x&248)==(target.x&248) and (pixel.y&248)==(target.y&248) and (pixel.z&240)==(target.z&240)

static func edge_bounds(actor) -> Array:
	if not actor.visible or not actor.texture or actor.size_percent==0:
		return raw_bounds(actor)
	var image: Image=actor.collision_image()
	if not image or image.is_empty(): return raw_bounds(actor)
	var resolution: float=actor.outfits[actor.costume][3]
	var width: float=image.get_width()/resolution
	var height: float=image.get_height()/resolution
	if width<=0 or height<=0: return raw_bounds(actor)
	var m: PackedFloat32Array=actor.collision_matrix_cache
	var result: Array=[INF,INF,-INF,-INF]
	for y in range(ceili(height)):
		var left:=-1
		var right:=-1
		for x in range(ceili(width)):
			var uv:=effect_uv(actor,Vector2(x/width,y/height))
			var u:=floori(uv.x*(image.get_width()-1))
			var v:=floori(uv.y*(image.get_height()-1))
			if alpha_at(image,u,v) or alpha_at(image,u+1,v) or alpha_at(image,u,v+1) or alpha_at(image,u+1,v+1):
				left=x
				break
		if left<0: continue
		for x in range(ceili(width)-1,left-1,-1):
			var uv:=effect_uv(actor,Vector2(x/width,y/height))
			var u:=floori(uv.x*(image.get_width()-1))
			var v:=floori(uv.y*(image.get_height()-1))
			if alpha_at(image,u,v) or alpha_at(image,u+1,v) or alpha_at(image,u,v+1) or alpha_at(image,u+1,v+1):
				right=x
				break
		for x in [left,right]:
			var cx: float=0.5-(x+0.5)/width
			var cy: float=(y+0.5)/height-0.5
			var wx: float=m[0]*cx+m[2]*cy+m[4]
			var wy: float=m[1]*cx+m[3]*cy+m[5]
			result[0]=minf(result[0],wx);result[1]=minf(result[1],wy)
			result[2]=maxf(result[2],wx);result[3]=maxf(result[3],wy)
	return result if is_finite(result[0]) else raw_bounds(actor)

static func touching_object(actor, object: Variant) -> bool:
	prepare_actor(actor)
	var name: String=actor.text_of(object)
	if name=="_edge_":
		var rect:=edge_bounds(actor)
		return rect[0]<-actor.clock.stage_width/2.0 or rect[1]<-actor.clock.stage_height/2.0 or rect[2]>actor.clock.stage_width/2.0 or rect[3]>actor.clock.stage_height/2.0
	if name=="_mouse_":
		var point:=Vector2(actor.clock.stage_width/2.0+actor.clock.mouse_scratch.x,actor.clock.stage_height/2.0-actor.clock.mouse_scratch.y).round()
		return alpha_touch(actor,point)
	if not actor.visible:
		return false
	var own:=query_bounds(actor)
	if not own.has_area():
		return false
	for other in actor.clock.actors:
		if other==actor or not other.visible or other.scratch_name!=name or other==actor.stage:
			continue
		prepare_actor(other)
		var candidate:=inclusive_intersection(snapped_bounds(other),own)
		if candidate.size.x<0 or candidate.size.y<0:
			continue
		for x in range(int(candidate.position.x),int(candidate.end.x)+1):
			for y in range(int(candidate.position.y),int(candidate.end.y)+1):
				var point:=Vector2(x,y)
				if alpha_touch(actor,point) and alpha_touch(other,point):
					return true
	return false

static func scene_sample(actor, point: Vector2, candidates: Array) -> Vector4i:
	var result:=Vector4i(0,0,0,255)
	var remaining:=1.0
	# Sample front-to-back; an opaque foreground makes the hidden Pen and
	# backdrop irrelevant. In particular, do not rasterize covered ink.
	for other in candidates:
		var part: Vector4i=actor.clock.pen.cpu_sample(point) if other==null else sample(other,point)
		result.x=byte(result.x+part.x*remaining)
		result.y=byte(result.y+part.y*remaining)
		result.z=byte(result.z+part.z*remaining)
		remaining*=1-part.w/255.0
		if remaining==0:
			break
	result.x=byte(result.x+255*remaining)
	result.y=byte(result.y+255*remaining)
	result.z=byte(result.z+255*remaining)
	return result

static func touching_color(actor,target_value: Variant,mask_value: Variant=null) -> bool:
	prepare_actor(actor)
	var target:=rgb(target_value)
	var mask:=rgb(mask_value)
	var has_mask:=not is_same(mask_value,null)
	var own:=query_bounds(actor)
	if not own.has_area():
		return false
	var candidates:= []
	for other in actor.clock.actors:
		if other==actor or not other.visible:
			continue
		prepare_actor(other)
		if snapped_bounds(other).intersects(own,true):
			candidates.append(other)
	candidates.sort_custom(func(a,b): return a.z_index>b.z_index)
	if actor.clock.pen and actor.clock.pen.has_ink:
		var stage_index:=candidates.find(actor.stage)
		candidates.insert(stage_index if stage_index>=0 else candidates.size(),null)

	for x in range(int(own.position.x),int(own.end.x)+1):
		for y in range(int(own.position.y),int(own.end.y)+1):
			var point:=Vector2(x,y)
			var hit:=matches(sample(actor,point,true),mask,true) if has_mask else alpha_touch(actor,point)
			if hit and matches(scene_sample(actor,point,candidates),target):
				return true
	return false
