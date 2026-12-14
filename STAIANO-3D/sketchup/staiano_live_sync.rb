require 'sketchup.rb'
require 'extensions.rb'

module StaianoLiveSync
  unless file_loaded?(__FILE__)
    extension = SketchupExtension.new('Staiano Live Sync (sperimentale)', 'staiano_live_sync/main')
    extension.description = 'Sincronizzazione sperimentale di componenti HVAC, canali, muri e aperture.'
    extension.version = '0.1.0'
    extension.creator = 'Staiano'
    Sketchup.register_extension(extension, true)
    file_loaded(__FILE__)
  end
end
