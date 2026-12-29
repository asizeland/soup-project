# The SoupOS project.

As it stands this is a one person project. These sections are included here due to general relevance, seem more about the author of the project here [about the author](author.md).

Similarly due to this the project and author have no responsability for your system and cannot give the user guarantees.

  ## Use of AI.
  I work long hours on a ship and I am a marine engineer. I am not a programer or anything along the lines. But I am increadibly interested in unix and operating systems, I find them inreadibly interesting. I am actively studying in my free time outside of this work to pursue this interest. However a general lack of time and knowledge makes it so that I rely on AI to try out these ideas, I also do this as a way to meddle with these topics and learn about them a bit.
  
  ## BSD 3 clause license.
  This project certain beliefs quite strongly, first one is the importance of open source and the importance of freedom and empowerment which can come be obtained via opensource software. While I will gladly see this project to completion, I am simply making this project for the sake of trying the idea itself. I do genuinely invite anybody with more knowledge than myself to either come work in this project or alternatively re-purpose my idea/programs for their own purposes. I am open to new ideas, to learning and overal I would just like to see if my ideas hold any value.

  Whenever possible all my projects will be under this same license.

## Operating system.
This project aims to create an operating system where the tools, documentation and feel like one coherent bundle. System components such as the package manager, init system and similar should be built to work together. The user should feel minimal friction and should have to only learn intuitive interfaces, this way empowering the user to make fuller use of their system. 

Despite the inspiration from Gentoo, this project does not aim to have the breadth of support for hardware and architectures, nor the same degree of flexibility. This project will make use of set defaults as a way of emphasizing correctness, creating stable and predictable outcomes, tooling should emphasize this, then providing a means for users to make full use of their systems. 

The project does not aim to provide flexibility with the base system, if a user is interested in pursuing a different mixture of tools they are by all means free to do so, however this distribution simply aims to provide a rock solid foundation and tools which do not compromise functionality.

Documentation will cover all project specific elements for the moment. 

  ## Package manager (Yakimo).
  When will Yakimo reach v1.0.0?
  This will be the case once there is a proper installer for the system, binary package workflows are confirmed working (even if not standard as this may be limited until further into the project's future), wayland support is added, a breadth of packages are available for users to enable most day to day activities including games.

  The package manager was designed around the idea of simple intuitive commands, see basic commands and day-to-day use in the [SoupOS handbook)](user-guide.md). Furthermore, it is intended to use self-hosting friendly mechanisms allowing users to utilize their own packages and help with maintaining said package based. A number of mechanisms exist in place to ensure both correctness and avoid various issues such as undeclared dependencies. It also allows configuration to allow for users to customize various aspects of the package manager.

  If you are interested in the technical aspects I suggest reading the [technical manual](technical-manual.md).

  Currently, a couple factors in Yakimo cause considerably higher disk usage than you may expect. Once the project reaches v1.0.0 this will be a development focus, aiming to drastically reduce this.

  ## Future additions to the project.
  - Init system.
  The project will also attempt its own init system once the package manager reaches v1.0.0. It will be a hybrid of openrc and s6, designed to work around yakimo (as there are currently some work arounds to have services work).
  - Bootloader.
  The project currently aims to make use of existing bootloader projects. Currently the project does not have any specific reason to pursue its own design. 
  - Author's projects:
  A few projects will be attempted as a way to learn to programming and to potentially benefit the future of this project as a whole.

## Support.
I am support I will provide support as I am able to. I will eventually prepare an email to which project enquiries can be sent to, both for support and general interest.

## Project names.
The names are largely based of certain experiences in my life that I hold dear, sadly explaining these will not make them make sense, I suggest you take them as a series of silly names instead :)
