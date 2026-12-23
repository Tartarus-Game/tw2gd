extends Resource
# Editor-visible asset resource. Godot's Inspector can edit textures, names,
# exact double-precision centers and audio streams without changing logic.
@export var costume_names: PackedStringArray
@export var textures: Array[Texture2D]
@export var center_x: PackedFloat64Array
@export var center_y: PackedFloat64Array
@export var bitmap_resolution: PackedFloat64Array
@export var vector_format: PackedByteArray
@export var sound_names: PackedStringArray
@export var streams: Array[AudioStream]

func costumes() -> Array:
	var result: Array=[]
	for i in textures.size():
		result.append([textures[i],center_x[i],center_y[i],bitmap_resolution[i],costume_names[i],bool(vector_format[i])])
	return result

func sounds() -> Array:
	var result: Array=[]
	for i in streams.size():
		result.append([sound_names[i],streams[i]])
	return result
